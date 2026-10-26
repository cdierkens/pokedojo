/**
 * Integration test: the Firestore SyncedLogStore writes under
 * `workspaces/{uid}/syncedLogs/{logKey}`, creates exactly once under
 * concurrent posts, counts only pending logs and never crosses uids.
 *
 * Requires FIRESTORE_EMULATOR_HOST (see scripts/with-firebase-emulators.sh).
 * Run via `pnpm test:integration`.
 */
import type { Game, SyncedLog } from "@pokedojo/types";

import { pastedSyncedLog, SyncedLogStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { FirestoreClient } from "../firestore-client.js";
import { getDb } from "../firestore.js";
import { makeFirestoreSyncedLogStore, SyncedLogStoreLayer } from "./synced-log-store-firestore.js";

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;

const db = getDb();
const suffix = randomUUID().slice(0, 8);
const uidFor = (name: string) => `${name}-${suffix}`;

const DECK_HINT: NonNullable<SyncedLog["deckHint"]> = {
  archetype: { cards: ["sharpedo", "toxtricity"], id: "limitless:354/1", label: "Sharpedo Toxtricity" },
  decklist: "Pokémon: 4\n\nTrainer: 4\n\nEnergy: 4\n\nTotal Cards: 12\n",
  format: "TEF-30C",
  identity: null,
  opponentArchetype: null,
};

const sampleLog = (id: string, status: SyncedLog["status"] = "pending"): SyncedLog => ({
  appVersion: "1.4.0",
  deckHint: null,
  gameId: null,
  id,
  origin: "tracker",
  parseError: null,
  playerName: "cdierkens",
  preview: {
    localPlayerName: "cdierkens",
    opponentArchetypeDetected: null,
    opponentName: "Kingofslowbros",
    players: ["cdierkens", "Kingofslowbros"],
    winner: "opponent",
  },
  rawLog: "Setup\n",
  receivedAt: 2_000,
  savedAt: 1_000,
  status,
  tokenId: "token-1",
});

const sampleGame = (id: string): Game => ({
  createdAt: 1_000,
  deckId: "deck-1",
  deckVersionId: "version-1",
  id,
  localPlayerName: "cdierkens",
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "Kingofslowbros",
  rawLog: "Setup\n",
  summary: {
    firstKnockoutBy: null,
    knockoutsByPlayer: { opponent: 0, self: 0 },
    prizesByPlayer: { opponent: 0, self: 0 },
    totalEntries: 0,
    turnCount: 0,
    winner: "opponent",
  },
});

const gamesOf = (uid: string) => db.collection("workspaces").doc(uid).collection("games");

const seedDeck = (uid: string) =>
  db.collection("workspaces").doc(uid).collection("decks").doc("deck-1").set({
    archetype: null,
    createdAt: 1_000,
    currentVersionId: "version-1",
    format: "TEF-30C",
    id: "deck-1",
    name: "Deck",
    notes: "",
    parentDeckId: null,
    ruleset: { id: "standard", label: "Standard" },
    updatedAt: 1_000,
  });

describeEmulator("Firestore SyncedLogStore (emulator)", () => {
  it("creates exactly once when the same log is posted concurrently", async () => {
    const store = makeFirestoreSyncedLogStore(db, uidFor("race"));
    const results = await Effect.runPromise(
      Effect.all(
        Array.from({ length: 5 }, () => store.create(sampleLog("race-key"))),
        { concurrency: "unbounded" },
      ),
    );
    expect(results.filter((result) => result === "created")).toHaveLength(1);
    expect(results.filter((result) => result === "exists")).toHaveLength(4);
  });

  it("round-trips a log under the workspace path and returns none for a missing key", async () => {
    const uid = uidFor("roundtrip");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await Effect.runPromise(store.create(sampleLog("k1")));
    const loaded = await Effect.runPromise(store.get("k1"));
    expect(Option.getOrNull(loaded)).toEqual(sampleLog("k1"));
    const raw = await db.collection("workspaces").doc(uid).collection("syncedLogs").doc("k1").get();
    expect(raw.exists).toBe(true);
    expect(Option.isNone(await Effect.runPromise(store.get("missing")))).toBe(true);
  });

  it("round-trips a nested deck hint", async () => {
    const store = makeFirestoreSyncedLogStore(db, uidFor("hint"));
    const hinted = { ...sampleLog("hinted"), deckHint: DECK_HINT };
    await Effect.runPromise(store.create(hinted));
    expect(Option.getOrNull(await Effect.runPromise(store.get("hinted")))).toEqual(hinted);
  });

  it("counts only pending logs", async () => {
    const store = makeFirestoreSyncedLogStore(db, uidFor("count"));
    await Effect.runPromise(store.create(sampleLog("p1")));
    await Effect.runPromise(store.create(sampleLog("p2")));
    await Effect.runPromise(store.create(sampleLog("d1", "dismissed")));
    expect(await Effect.runPromise(store.countPending)).toBe(2);
  });

  it("never reads another uid's logs", async () => {
    await Effect.runPromise(makeFirestoreSyncedLogStore(db, uidFor("owner")).create(sampleLog("private")));
    const stranger = makeFirestoreSyncedLogStore(db, uidFor("stranger"));
    expect(Option.isNone(await Effect.runPromise(stranger.get("private")))).toBe(true);
    expect(await Effect.runPromise(stranger.countPending)).toBe(0);
  });

  it("fails every operation for a uid that is not a single path segment", async () => {
    const store = makeFirestoreSyncedLogStore(db, "a/b");
    const write = await Effect.runPromise(Effect.either(store.create(sampleLog("x"))));
    expect(write).toMatchObject({ _tag: "Left", left: { _tag: "SyncedLogStoreError" } });
    const layer = SyncedLogStoreLayer("a/b").pipe(Layer.provide(Layer.succeed(FirestoreClient, { db })));
    const viaLayer = await Effect.runPromise(
      Effect.either(Effect.flatMap(SyncedLogStore, (store) => store.countPending).pipe(Effect.provide(layer))),
    );
    expect(viaLayer).toMatchObject({ _tag: "Left", left: { _tag: "SyncedLogStoreError" } });
  });
  it("lists only pending logs, newest savedAt first", async () => {
    const store = makeFirestoreSyncedLogStore(db, uidFor("list"));
    await Effect.runPromise(store.create({ ...sampleLog("old"), savedAt: 100 }));
    await Effect.runPromise(store.create({ ...sampleLog("new"), savedAt: 300 }));
    await Effect.runPromise(store.create({ ...sampleLog("mid"), savedAt: 200 }));
    await Effect.runPromise(store.create({ ...sampleLog("gone", "dismissed"), savedAt: 400 }));
    const pending = await Effect.runPromise(store.listPending);
    expect(pending.map((log) => log.id)).toEqual(["new", "mid", "old"]);
  });

  it("finds a log by game id and saves over an existing log", async () => {
    const store = makeFirestoreSyncedLogStore(db, uidFor("find"));
    await Effect.runPromise(store.create(sampleLog("k1")));
    await Effect.runPromise(store.save({ ...sampleLog("k1", "assigned"), gameId: "game-7", rawLog: null }));
    expect(Option.getOrNull(await Effect.runPromise(store.findByGameId("game-7")))).toMatchObject({
      id: "k1",
      rawLog: null,
      status: "assigned",
    });
    expect(Option.isNone(await Effect.runPromise(store.findByGameId("game-0")))).toBe(true);
  });

  it("assigns a pending log: writes the game under the workspace and clears the raw log", async () => {
    const uid = uidFor("assign");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await Effect.runPromise(store.create(sampleLog("k1")));
    expect(await Effect.runPromise(store.assign("k1", sampleGame("game-1")))).toBe("assigned");
    const game = await gamesOf(uid).doc("game-1").get();
    expect(game.data()).toEqual(sampleGame("game-1"));
    expect(Option.getOrNull(await Effect.runPromise(store.get("k1")))).toMatchObject({
      gameId: "game-1",
      rawLog: null,
      status: "assigned",
    });
  });

  it("reports not-pending for assigned and missing logs without writing a game", async () => {
    const uid = uidFor("notpending");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await Effect.runPromise(store.create(sampleLog("a1", "assigned")));
    expect(await Effect.runPromise(store.assign("a1", sampleGame("game-a")))).toBe("not-pending");
    expect(await Effect.runPromise(store.assign("missing", sampleGame("game-m")))).toBe("not-pending");
    expect((await gamesOf(uid).get()).size).toBe(0);
  });

  it("reports deck-missing and writes no game when the game's deck does not exist", async () => {
    const uid = uidFor("nodeck");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await Effect.runPromise(store.create(sampleLog("k1")));
    expect(await Effect.runPromise(store.assign("k1", sampleGame("game-n")))).toBe("deck-missing");
    expect((await gamesOf(uid).get()).size).toBe(0);
    expect(Option.getOrNull(await Effect.runPromise(store.get("k1")))?.status).toBe("pending");
  });

  it("assigns exactly once when the same log is assigned concurrently", async () => {
    const uid = uidFor("assign-race");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await Effect.runPromise(store.create(sampleLog("k1")));
    const results = await Effect.runPromise(
      Effect.all([store.assign("k1", sampleGame("game-x")), store.assign("k1", sampleGame("game-y"))], {
        concurrency: "unbounded",
      }),
    );
    expect(results.filter((result) => result === "assigned")).toHaveLength(1);
    expect(results.filter((result) => result === "not-pending")).toHaveLength(1);
    expect((await gamesOf(uid).get()).size).toBe(1);
  });
  it("dismisses a pending log once and never an assigned one", async () => {
    const store = makeFirestoreSyncedLogStore(db, uidFor("dismiss"));
    await Effect.runPromise(store.create({ ...sampleLog("k1"), deckHint: DECK_HINT }));
    await Effect.runPromise(store.create(sampleLog("a1", "assigned")));
    expect(await Effect.runPromise(store.dismiss("k1"))).toBe("dismissed");
    expect(await Effect.runPromise(store.dismiss("k1"))).toBe("not-pending");
    expect(await Effect.runPromise(store.dismiss("a1"))).toBe("not-pending");
    expect(await Effect.runPromise(store.dismiss("missing"))).toBe("not-pending");
    expect(Option.getOrNull(await Effect.runPromise(store.get("k1")))).toMatchObject({
      deckHint: null,
      rawLog: null,
      status: "dismissed",
    });
  });

  // The emulator's lock contention makes the losing transaction retry for seconds.
  it("lets exactly one of a racing assign and dismiss win, leaving the record consistent", async () => {
    const uid = uidFor("assign-dismiss");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await Effect.runPromise(store.create(sampleLog("k1")));
    const [assigned, dismissed] = await Effect.runPromise(
      Effect.all([store.assign("k1", sampleGame("game-r")), store.dismiss("k1")], { concurrency: "unbounded" }),
    );
    expect([assigned === "assigned", dismissed === "dismissed"].filter(Boolean)).toHaveLength(1);
    const record = Option.getOrNull(await Effect.runPromise(store.get("k1")));
    const games = (await gamesOf(uid).get()).size;
    if (assigned === "assigned") {
      expect(record).toMatchObject({ gameId: "game-r", rawLog: null, status: "assigned" });
      expect(games).toBe(1);
    } else {
      expect(record).toMatchObject({ gameId: null, rawLog: null, status: "dismissed" });
      expect(games).toBe(0);
    }
  }, 20_000);
});

const META = { receivedAt: 5_000 };
const recordOf = async (uid: string, key: string) =>
  Option.getOrNull(await Effect.runPromise(makeFirestoreSyncedLogStore(db, uid).get(key)));

describeEmulator("Firestore SyncedLogStore.pasteAssign (emulator)", () => {
  it("writes the game and a paste record when the key is new", async () => {
    const uid = uidFor("paste-new");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    expect(await Effect.runPromise(store.pasteAssign("k1", sampleGame("game-1"), META))).toEqual({ _tag: "assigned" });
    expect((await gamesOf(uid).doc("game-1").get()).data()).toEqual(sampleGame("game-1"));
    expect(await recordOf(uid, "k1")).toEqual(pastedSyncedLog("k1", sampleGame("game-1"), 5_000));
  });

  it.each(["pending", "dismissed"] as const)("assigns a %s record and writes the game", async (status) => {
    const uid = uidFor(`paste-${status}`);
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await Effect.runPromise(store.create(sampleLog("k1", status)));
    expect(await Effect.runPromise(store.pasteAssign("k1", sampleGame("game-1"), META))).toEqual({ _tag: "assigned" });
    expect((await gamesOf(uid).get()).size).toBe(1);
    expect(await recordOf(uid, "k1")).toMatchObject({ gameId: "game-1", origin: "tracker", rawLog: null, status: "assigned" });
  });

  it("reports a duplicate and writes nothing when the record's game exists", async () => {
    const uid = uidFor("paste-dup");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await gamesOf(uid).doc("game-old").set(sampleGame("game-old"));
    await Effect.runPromise(store.create({ ...sampleLog("k1", "assigned"), gameId: "game-old", rawLog: null }));
    expect(await Effect.runPromise(store.pasteAssign("k1", sampleGame("game-new"), META))).toEqual({
      _tag: "duplicate",
      gameId: "game-old",
    });
    expect((await gamesOf(uid).get()).size).toBe(1);
    expect((await recordOf(uid, "k1"))?.gameId).toBe("game-old");
  });

  it("heals an assigned record whose game is gone", async () => {
    const uid = uidFor("paste-heal");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await Effect.runPromise(store.create({ ...sampleLog("k1", "assigned"), gameId: "game-gone", rawLog: null }));
    expect(await Effect.runPromise(store.pasteAssign("k1", sampleGame("game-new"), META))).toEqual({ _tag: "assigned" });
    expect((await gamesOf(uid).doc("game-new").get()).exists).toBe(true);
    expect((await recordOf(uid, "k1"))?.gameId).toBe("game-new");
  });

  it("heals an assigned record whose game's deck is gone", async () => {
    const uid = uidFor("paste-orphan");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await gamesOf(uid).doc("game-orphan").set({ ...sampleGame("game-orphan"), deckId: "deck-gone" });
    await Effect.runPromise(store.create({ ...sampleLog("k1", "assigned"), gameId: "game-orphan", rawLog: null }));
    expect(await Effect.runPromise(store.pasteAssign("k1", sampleGame("game-new"), META))).toEqual({ _tag: "assigned" });
    expect((await gamesOf(uid).doc("game-new").get()).exists).toBe(true);
    expect((await recordOf(uid, "k1"))?.gameId).toBe("game-new");
  });

  it("reports deck-missing and writes nothing when the deck is gone", async () => {
    const uid = uidFor("paste-nodeck");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await Effect.runPromise(store.create(sampleLog("k1")));
    expect(await Effect.runPromise(store.pasteAssign("k1", sampleGame("game-1"), META))).toEqual({ _tag: "deck-missing" });
    expect(await Effect.runPromise(store.pasteAssign("k2", sampleGame("game-2"), META))).toEqual({ _tag: "deck-missing" });
    expect((await gamesOf(uid).get()).size).toBe(0);
    expect((await recordOf(uid, "k1"))?.status).toBe("pending");
    expect(await recordOf(uid, "k2")).toBeNull();
  });

  it("leaves one game and an assigned record when a paste races a tracker create", async () => {
    const uid = uidFor("paste-vs-create");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await Effect.runPromise(
      Effect.all([store.pasteAssign("k1", sampleGame("game-p"), META), store.create(sampleLog("k1"))], {
        concurrency: "unbounded",
      }),
    );
    expect((await gamesOf(uid).get()).size).toBe(1);
    expect(await recordOf(uid, "k1")).toMatchObject({ gameId: "game-p", rawLog: null, status: "assigned" });
  }, 20_000);

  it("writes exactly one game when a paste races an Inbox assign", async () => {
    const uid = uidFor("paste-vs-assign");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await Effect.runPromise(store.create(sampleLog("k1")));
    await Effect.runPromise(
      Effect.all([store.pasteAssign("k1", sampleGame("game-p"), META), store.assign("k1", sampleGame("game-i"))], {
        concurrency: "unbounded",
      }),
    );
    const games = await gamesOf(uid).get();
    expect(games.size).toBe(1);
    expect(await recordOf(uid, "k1")).toMatchObject({ gameId: games.docs[0]?.id, status: "assigned" });
  }, 20_000);
});

describeEmulator("Firestore SyncedLogStore.recordExistingGame (emulator)", () => {
  const recordTwice = async (name: string, setup: (uid: string) => Promise<unknown>) => {
    const uid = uidFor(name);
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await setup(uid);
    const first = await Effect.runPromise(store.recordExistingGame("k1", sampleGame("game-1")));
    const second = await Effect.runPromise(store.recordExistingGame("k1", sampleGame("game-1")));
    return { first, games: (await gamesOf(uid).get()).size, record: await recordOf(uid, "k1"), second };
  };

  it("creates a paste record when the key is new, then skips on a re-run", async () => {
    const out = await recordTwice("record-new", async () => undefined);
    expect([out.first, out.second]).toEqual(["recorded", "skipped"]);
    expect(out.record).toEqual(pastedSyncedLog("k1", sampleGame("game-1"), 1_000));
    expect(out.games).toBe(0);
  });

  it.each(["pending", "dismissed"] as const)("assigns a %s record to the game", async (status) => {
    const out = await recordTwice(`record-${status}`, (uid) =>
      Effect.runPromise(makeFirestoreSyncedLogStore(db, uid).create(sampleLog("k1", status))),
    );
    expect([out.first, out.second]).toEqual(["recorded", "skipped"]);
    expect(out.record).toMatchObject({ gameId: "game-1", origin: "tracker", rawLog: null, status: "assigned" });
  });

  it("reports a duplicate for a record assigned to another game that exists", async () => {
    const out = await recordTwice("record-other", async (uid) => {
      await gamesOf(uid).doc("game-other").set(sampleGame("game-other"));
      await Effect.runPromise(
        makeFirestoreSyncedLogStore(db, uid).create({ ...sampleLog("k1", "assigned"), gameId: "game-other", rawLog: null }),
      );
    });
    expect([out.first, out.second]).toEqual(["duplicate", "duplicate"]);
    expect(out.record?.gameId).toBe("game-other");
  });

  it("re-points a record assigned to a game whose deck is gone", async () => {
    const out = await recordTwice("record-orphan", async (uid) => {
      await gamesOf(uid).doc("game-orphan").set({ ...sampleGame("game-orphan"), deckId: "deck-gone" });
      await Effect.runPromise(
        makeFirestoreSyncedLogStore(db, uid).create({ ...sampleLog("k1", "assigned"), gameId: "game-orphan", rawLog: null }),
      );
    });
    expect([out.first, out.second]).toEqual(["recorded", "skipped"]);
    expect(out.record?.gameId).toBe("game-1");
  });

  it("re-points a record assigned to a game that is gone", async () => {
    const out = await recordTwice("record-gone", (uid) =>
      Effect.runPromise(
        makeFirestoreSyncedLogStore(db, uid).create({ ...sampleLog("k1", "assigned"), gameId: "game-gone", rawLog: null }),
      ),
    );
    expect([out.first, out.second]).toEqual(["recorded", "skipped"]);
    expect(out.record?.gameId).toBe("game-1");
  });

  it("reports deck-missing and writes nothing when the incoming game's deck is gone", async () => {
    const uid = uidFor("record-nodeck");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await Effect.runPromise(store.create(sampleLog("k2")));
    const fresh = await Effect.runPromise(store.recordExistingGame("k1", sampleGame("game-1")));
    const pending = await Effect.runPromise(store.recordExistingGame("k2", sampleGame("game-2")));
    expect([fresh, pending]).toEqual(["deck-missing", "deck-missing"]);
    expect(await recordOf(uid, "k1")).toBeNull();
    expect((await recordOf(uid, "k2"))?.status).toBe("pending");
  });
});


describeEmulator("Firestore SyncedLogStore.importAssign (emulator)", () => {
  const importTwice = async (name: string, setup: (uid: string) => Promise<unknown>) => {
    const uid = uidFor(name);
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await setup(uid);
    const first = await Effect.runPromise(store.importAssign("k1", sampleGame("game-1")));
    const second = await Effect.runPromise(store.importAssign("k1", { ...sampleGame("game-1"), opponentName: "Renamed" }));
    const game = await gamesOf(uid).doc("game-1").get();
    return { first, game: game.exists ? game.data() : null, record: await recordOf(uid, "k1"), second };
  };
  const assignedTo = (uid: string, gameId: string) =>
    Effect.runPromise(
      makeFirestoreSyncedLogStore(db, uid).create({ ...sampleLog("k1", "assigned"), gameId, rawLog: null }),
    );

  it("writes the game and a paste record when the key is new, and re-imports the same game", async () => {
    const out = await importTwice("import-new", async () => undefined);
    expect([out.first, out.second]).toEqual(["imported", "imported"]);
    expect(out.game).toMatchObject({ id: "game-1", opponentName: "Renamed" });
    expect(out.record).toEqual(pastedSyncedLog("k1", sampleGame("game-1"), 1_000));
  });

  it("assigns a pending record and writes the game", async () => {
    const out = await importTwice("import-pending", (uid) =>
      Effect.runPromise(makeFirestoreSyncedLogStore(db, uid).create(sampleLog("k1"))),
    );
    expect(out.first).toBe("imported");
    expect(out.record).toMatchObject({ gameId: "game-1", origin: "tracker", rawLog: null, status: "assigned" });
  });

  it("writes no game when the log is assigned to another live game", async () => {
    const out = await importTwice("import-dup", async (uid) => {
      await gamesOf(uid).doc("game-other").set(sampleGame("game-other"));
      await assignedTo(uid, "game-other");
    });
    expect([out.first, out.second]).toEqual(["duplicate", "duplicate"]);
    expect(out.game).toBeNull();
    expect(out.record?.gameId).toBe("game-other");
  });

  it("heals a record whose game is gone or has lost its deck", async () => {
    const gone = await importTwice("import-gone", (uid) => assignedTo(uid, "game-gone"));
    const orphan = await importTwice("import-orphan", async (uid) => {
      await gamesOf(uid).doc("game-orphan").set({ ...sampleGame("game-orphan"), deckId: "deck-gone" });
      await assignedTo(uid, "game-orphan");
    });
    for (const out of [gone, orphan]) {
      expect(out.first).toBe("imported");
      expect(out.game).not.toBeNull();
      expect(out.record?.gameId).toBe("game-1");
    }
  });

  it("reports deck-missing and writes nothing when the game's deck is gone", async () => {
    const uid = uidFor("import-nodeck");
    const store = makeFirestoreSyncedLogStore(db, uid);
    expect(await Effect.runPromise(store.importAssign("k1", sampleGame("game-1")))).toBe("deck-missing");
    expect((await gamesOf(uid).doc("game-1").get()).exists).toBe(false);
    expect(await recordOf(uid, "k1")).toBeNull();
  });
});

describeEmulator("Firestore SyncedLogStore.dismissAssigned (emulator)", () => {
  const assignedTo = (gameId: string): SyncedLog => ({ ...sampleLog("k1", "assigned"), gameId, rawLog: null });

  it("dismisses a record still assigned to the deleted game and clears its game", async () => {
    const uid = uidFor("dismiss-assigned");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await Effect.runPromise(store.create(assignedTo("game-1")));
    expect(await Effect.runPromise(store.dismissAssigned("k1", "game-1"))).toBe("dismissed");
    expect(await recordOf(uid, "k1")).toMatchObject({ gameId: null, rawLog: null, status: "dismissed" });
  });

  it("reports not-assigned for another game, a pending record and a missing one", async () => {
    const uid = uidFor("dismiss-assigned-skip");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await Effect.runPromise(store.create(assignedTo("game-2")));
    await Effect.runPromise(store.create(sampleLog("k2")));
    expect(await Effect.runPromise(store.dismissAssigned("k1", "game-1"))).toBe("not-assigned");
    expect(await Effect.runPromise(store.dismissAssigned("k2", "game-1"))).toBe("not-assigned");
    expect(await Effect.runPromise(store.dismissAssigned("k3", "game-1"))).toBe("not-assigned");
    expect((await recordOf(uid, "k1"))?.gameId).toBe("game-2");
    expect((await recordOf(uid, "k2"))?.status).toBe("pending");
  });

  it("leaves the record on the new game when a delete's dismissal races a re-paste", async () => {
    const uid = uidFor("dismiss-vs-paste");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await seedDeck(uid);
    await Effect.runPromise(store.create(assignedTo("game-deleted")));
    await Effect.runPromise(
      Effect.all([store.pasteAssign("k1", sampleGame("game-new"), META), store.dismissAssigned("k1", "game-deleted")], {
        concurrency: "unbounded",
      }),
    );
    expect(await recordOf(uid, "k1")).toMatchObject({ gameId: "game-new", status: "assigned" });
  }, 20_000);
});
