import type { Deck, Game, SyncedLog } from "@pokedojo/types";

import { Cause, Deferred, Effect, Exit, Fiber, Layer, Option } from "effect";
import { describe, expect, it } from "vitest";

import { InMemoryWorkspaceStoreLayer } from "../workshop/in-memory-workspace-store.js";
import { WorkspaceStore, WorkspaceStoreError, type WorkspaceStoreService } from "../workshop/workspace-store.js";
import { InMemorySyncedLogStoreLayer, makeInMemorySyncedLogStore } from "./in-memory-synced-log-store.js";
import { MAX_PENDING_SYNCED_LOGS, pastedSyncedLog, SyncedLogStore, type SyncedLogStoreService } from "./synced-log-store.js";

const sampleLog = (id: string, status: SyncedLog["status"] = "pending", savedAt = 1_000): SyncedLog => ({
  appVersion: "1.4.0",
  deckHint: null,
  gameId: null,
  id,
  origin: "tracker",
  parseError: null,
  playerName: "cdierkens",
  preview: null,
  rawLog: "Setup\n",
  receivedAt: 2_000,
  savedAt,
  status,
  tokenId: "token-1",
});

const DECK_HINT: NonNullable<SyncedLog["deckHint"]> = {
  archetype: { cards: ["sharpedo", "toxtricity"], id: "limitless:354/1", label: "Sharpedo Toxtricity" },
  decklist: "Pokémon: 4\n\nTrainer: 4\n\nEnergy: 4\n\nTotal Cards: 12\n",
  format: "TEF-30C",
  identity: null,
  opponentArchetype: null,
};

const sampleGame = (id = "game-1"): Game => ({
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
    winner: null,
  },
});

const sampleDeck: Deck = {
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
};

const noSink = () => Effect.void;

const recordingStore = async () => {
  const sunk: Game[] = [];
  const store = await Effect.runPromise(
    makeInMemorySyncedLogStore((game) => Effect.sync(() => void sunk.push(game))),
  );
  return { store, sunk };
};

describe("InMemorySyncedLogStore", () => {
  it("creates once and reports exists on the second create", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore(noSink));
    expect(await Effect.runPromise(store.create(sampleLog("k1")))).toBe("created");
    expect(await Effect.runPromise(store.create({ ...sampleLog("k1"), playerName: "other" }))).toBe("exists");
    const stored = await Effect.runPromise(store.get("k1"));
    expect(Option.getOrNull(stored)?.playerName).toBe("cdierkens");
  });

  it("returns none for an unknown key", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore(noSink));
    expect(Option.isNone(await Effect.runPromise(store.get("missing")))).toBe(true);
  });

  it("counts only pending logs", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore(noSink));
    await Effect.runPromise(store.create(sampleLog("p1")));
    await Effect.runPromise(store.create(sampleLog("p2")));
    await Effect.runPromise(store.create(sampleLog("d1", "dismissed")));
    await Effect.runPromise(store.create(sampleLog("a1", "assigned")));
    expect(await Effect.runPromise(store.countPending)).toBe(2);
  });

  it("builds an independent store per run", async () => {
    const first = await Effect.runPromise(makeInMemorySyncedLogStore(noSink));
    const second = await Effect.runPromise(makeInMemorySyncedLogStore(noSink));
    await Effect.runPromise(first.create(sampleLog("k1")));
    expect(Option.isNone(await Effect.runPromise(second.get("k1")))).toBe(true);
  });

  it("caps the Inbox at 500 pending logs", () => {
    expect(MAX_PENDING_SYNCED_LOGS).toBe(500);
  });

  it("lists only pending logs, newest savedAt first", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore(noSink));
    await Effect.runPromise(store.create(sampleLog("old", "pending", 100)));
    await Effect.runPromise(store.create(sampleLog("new", "pending", 300)));
    await Effect.runPromise(store.create(sampleLog("mid", "pending", 200)));
    await Effect.runPromise(store.create(sampleLog("gone", "dismissed", 400)));
    const pending = await Effect.runPromise(store.listPending);
    expect(pending.map((log) => log.id)).toEqual(["new", "mid", "old"]);
  });

  it("finds a log by its game id", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore(noSink));
    await Effect.runPromise(store.create({ ...sampleLog("a1", "assigned"), gameId: "game-9", rawLog: null }));
    expect(Option.getOrNull(await Effect.runPromise(store.findByGameId("game-9")))?.id).toBe("a1");
    expect(Option.isNone(await Effect.runPromise(store.findByGameId("game-0")))).toBe(true);
  });

  it("saves over an existing log", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore(noSink));
    await Effect.runPromise(store.create(sampleLog("k1")));
    await Effect.runPromise(store.save({ ...sampleLog("k1", "dismissed"), rawLog: null }));
    expect(Option.getOrNull(await Effect.runPromise(store.get("k1")))).toMatchObject({ rawLog: null, status: "dismissed" });
  });

  it("assigns a pending log: writes the game and clears the raw log", async () => {
    const { store, sunk } = await recordingStore();
    await Effect.runPromise(store.create(sampleLog("k1")));
    expect(await Effect.runPromise(store.assign("k1", sampleGame()))).toBe("assigned");
    expect(sunk.map((game) => game.id)).toEqual(["game-1"]);
    expect(Option.getOrNull(await Effect.runPromise(store.get("k1")))).toMatchObject({
      gameId: "game-1",
      rawLog: null,
      status: "assigned",
    });
  });

  it("reports not-pending for assigned, dismissed and missing logs without writing a game", async () => {
    const { store, sunk } = await recordingStore();
    await Effect.runPromise(store.create(sampleLog("a1", "assigned")));
    await Effect.runPromise(store.create(sampleLog("d1", "dismissed")));
    for (const key of ["a1", "d1", "missing"]) {
      expect(await Effect.runPromise(store.assign(key, sampleGame()))).toBe("not-pending");
    }
    expect(sunk).toHaveLength(0);
  });

  it("assigns exactly once under concurrent assigns", async () => {
    const { store, sunk } = await recordingStore();
    await Effect.runPromise(store.create(sampleLog("k1")));
    const results = await Effect.runPromise(
      Effect.all(
        Array.from({ length: 4 }, (_, index) => store.assign("k1", sampleGame(`game-${index}`))),
        { concurrency: "unbounded" },
      ),
    );
    expect(results.filter((result) => result === "assigned")).toHaveLength(1);
    expect(sunk).toHaveLength(1);
  });

  it("reports deck-missing and keeps the log pending when the game's deck is gone", async () => {
    const sunk: Game[] = [];
    const store = await Effect.runPromise(
      makeInMemorySyncedLogStore(
        (game) => Effect.sync(() => void sunk.push(game)),
        () => Effect.succeed(false),
      ),
    );
    await Effect.runPromise(store.create(sampleLog("k1")));
    expect(await Effect.runPromise(store.assign("k1", sampleGame()))).toBe("deck-missing");
    expect(sunk).toHaveLength(0);
    expect(Option.getOrNull(await Effect.runPromise(store.get("k1")))?.status).toBe("pending");
  });

  it("fails with SyncedLogStoreError and keeps the log pending when the game write fails", async () => {
    const store = await Effect.runPromise(
      makeInMemorySyncedLogStore(() => Effect.fail(new WorkspaceStoreError({ message: "down" }))),
    );
    await Effect.runPromise(store.create(sampleLog("k1")));
    const exit = await Effect.runPromise(Effect.exit(store.assign("k1", sampleGame())));
    expect(Exit.isFailure(exit) && Cause.isFailType(exit.cause) ? exit.cause.error._tag : null).toBe(
      "SyncedLogStoreError",
    );
    expect(Option.getOrNull(await Effect.runPromise(store.get("k1")))?.status).toBe("pending");
  });

  it("dismisses a pending log and clears its raw log and deck hint", async () => {
    const { store } = await recordingStore();
    await Effect.runPromise(store.create({ ...sampleLog("k1"), deckHint: DECK_HINT }));
    expect(await Effect.runPromise(store.dismiss("k1"))).toBe("dismissed");
    expect(Option.getOrNull(await Effect.runPromise(store.get("k1")))).toMatchObject({
      deckHint: null,
      rawLog: null,
      status: "dismissed",
    });
  });

  it("reports not-pending when dismissing assigned, dismissed or missing logs", async () => {
    const { store } = await recordingStore();
    await Effect.runPromise(store.create(sampleLog("a1", "assigned")));
    await Effect.runPromise(store.create(sampleLog("d1", "dismissed")));
    for (const key of ["a1", "d1", "missing"]) {
      expect(await Effect.runPromise(store.dismiss(key))).toBe("not-pending");
    }
    expect(Option.getOrNull(await Effect.runPromise(store.get("a1")))?.status).toBe("assigned");
  });

  it("lets exactly one of a racing assign and dismiss win", async () => {
    const { store, sunk } = await recordingStore();
    await Effect.runPromise(store.create(sampleLog("k1")));
    const [assigned, dismissed] = await Effect.runPromise(
      Effect.all([store.assign("k1", sampleGame()), store.dismiss("k1")], { concurrency: "unbounded" }),
    );
    expect([assigned === "assigned", dismissed === "dismissed"].filter(Boolean)).toHaveLength(1);
    const record = Option.getOrNull(await Effect.runPromise(store.get("k1")));
    expect(record?.status === "assigned" ? sunk.length === 1 && record.gameId === "game-1" : sunk.length === 0).toBe(true);
  });

  it("serialises save and create with an in-flight assign", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const gate = yield* Deferred.make<void>();
        const entered = yield* Deferred.make<void>();
        const store = yield* makeInMemorySyncedLogStore(() =>
          Effect.zipRight(Deferred.succeed(entered, undefined), Deferred.await(gate)),
        );
        yield* store.create(sampleLog("k1"));
        const assigning = yield* Effect.fork(store.assign("k1", sampleGame()));
        yield* Deferred.await(entered);
        const saving = yield* Effect.fork(store.save({ ...sampleLog("k1", "dismissed"), rawLog: null }));
        const creating = yield* Effect.fork(store.create(sampleLog("k2")));
        yield* Effect.yieldNow();
        const blocked = [Option.isNone(yield* Fiber.poll(saving)), Option.isNone(yield* Fiber.poll(creating))];
        yield* Deferred.succeed(gate, undefined);
        yield* Fiber.join(assigning);
        yield* Fiber.join(saving);
        yield* Fiber.join(creating);
        return { blocked, k1: Option.getOrNull(yield* store.get("k1"))?.status };
      }),
    );
    expect(result).toEqual({ blocked: [true, true], k1: "dismissed" });
  });

  it("writes assigned games into the in-memory WorkspaceStore when built as a Layer", async () => {
    const program = Effect.gen(function* () {
      const logs = yield* SyncedLogStore;
      const workspace = yield* WorkspaceStore;
      yield* workspace.saveDeck(sampleDeck);
      yield* logs.create(sampleLog("k1"));
      yield* logs.assign("k1", sampleGame());
      return yield* workspace.getGame("game-1");
    });
    const game = await Effect.runPromise(
      program.pipe(Effect.provide(InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer)))),
    );
    expect(Option.getOrNull(game)?.id).toBe("game-1");
  });

  it("checks the deck in the in-memory WorkspaceStore when built as a Layer", async () => {
    const program = Effect.gen(function* () {
      const logs = yield* SyncedLogStore;
      const workspace = yield* WorkspaceStore;
      yield* logs.create(sampleLog("k1"));
      const result = yield* logs.assign("k1", sampleGame());
      return { game: yield* workspace.getGame("game-1"), result };
    });
    const out = await Effect.runPromise(
      program.pipe(Effect.provide(InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer)))),
    );
    expect(out.result).toBe("deck-missing");
    expect(Option.isNone(out.game)).toBe(true);
  });
});

const runWithWorkspace = <A, E>(program: Effect.Effect<A, E, SyncedLogStore | WorkspaceStore>) =>
  Effect.runPromise(
    program.pipe(Effect.provide(InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer)))),
  );

const META = { receivedAt: 5_000 };

describe("InMemorySyncedLogStore.pasteAssign", () => {
  it("builds a born-assigned paste record", () => {
    expect(pastedSyncedLog("k1", sampleGame(), 5_000)).toEqual({
      appVersion: null,
      deckHint: null,
      gameId: "game-1",
      id: "k1",
      origin: "paste",
      parseError: null,
      playerName: null,
      preview: null,
      rawLog: null,
      receivedAt: 5_000,
      savedAt: 1_000,
      status: "assigned",
      tokenId: null,
    });
  });

  it("writes the game and a paste record when the key is new", async () => {
    const out = await runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        yield* workspace.saveDeck(sampleDeck);
        const result = yield* logs.pasteAssign("k1", sampleGame(), META);
        return { game: yield* workspace.getGame("game-1"), record: yield* logs.get("k1"), result };
      }),
    );
    expect(out.result).toEqual({ _tag: "assigned" });
    expect(Option.isSome(out.game)).toBe(true);
    expect(Option.getOrNull(out.record)).toEqual(pastedSyncedLog("k1", sampleGame(), 5_000));
  });

  it.each(["pending", "dismissed"] as const)("assigns a %s record and writes the game", async (status) => {
    const out = await runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        yield* workspace.saveDeck(sampleDeck);
        yield* logs.create(sampleLog("k1", status));
        const result = yield* logs.pasteAssign("k1", sampleGame(), META);
        return { game: yield* workspace.getGame("game-1"), record: yield* logs.get("k1"), result };
      }),
    );
    expect(out.result).toEqual({ _tag: "assigned" });
    expect(Option.isSome(out.game)).toBe(true);
    expect(Option.getOrNull(out.record)).toMatchObject({ gameId: "game-1", origin: "tracker", rawLog: null, status: "assigned" });
  });

  it("reports a duplicate and writes nothing when the record's game exists", async () => {
    const out = await runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        yield* workspace.saveDeck(sampleDeck);
        yield* workspace.saveGame(sampleGame("game-old"));
        yield* logs.create({ ...sampleLog("k1", "assigned"), gameId: "game-old", rawLog: null });
        const result = yield* logs.pasteAssign("k1", sampleGame("game-new"), META);
        return { game: yield* workspace.getGame("game-new"), record: yield* logs.get("k1"), result };
      }),
    );
    expect(out.result).toEqual({ _tag: "duplicate", gameId: "game-old" });
    expect(Option.isNone(out.game)).toBe(true);
    expect(Option.getOrNull(out.record)?.gameId).toBe("game-old");
  });

  it("heals an assigned record whose game is gone: writes the game and re-points the record", async () => {
    const out = await runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        yield* workspace.saveDeck(sampleDeck);
        yield* logs.create({ ...sampleLog("k1", "assigned"), gameId: "game-gone", rawLog: null });
        const result = yield* logs.pasteAssign("k1", sampleGame("game-new"), META);
        return { game: yield* workspace.getGame("game-new"), record: yield* logs.get("k1"), result };
      }),
    );
    expect(out.result).toEqual({ _tag: "assigned" });
    expect(Option.isSome(out.game)).toBe(true);
    expect(Option.getOrNull(out.record)).toMatchObject({ gameId: "game-new", status: "assigned" });
  });

  it("heals an assigned record whose game's deck is gone, as if the game were gone", async () => {
    const out = await runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        yield* workspace.saveDeck(sampleDeck);
        yield* workspace.saveGame({ ...sampleGame("game-orphan"), deckId: "deck-gone" });
        yield* logs.create({ ...sampleLog("k1", "assigned"), gameId: "game-orphan", rawLog: null });
        const result = yield* logs.pasteAssign("k1", sampleGame("game-new"), META);
        return { game: yield* workspace.getGame("game-new"), record: yield* logs.get("k1"), result };
      }),
    );
    expect(out.result).toEqual({ _tag: "assigned" });
    expect(Option.isSome(out.game)).toBe(true);
    expect(Option.getOrNull(out.record)).toMatchObject({ gameId: "game-new", status: "assigned" });
  });

  it("reports deck-missing and writes nothing when the deck is gone", async () => {
    const out = await runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        yield* logs.create(sampleLog("k1"));
        const result = yield* logs.pasteAssign("k1", sampleGame(), META);
        const fresh = yield* logs.pasteAssign("k2", sampleGame("game-2"), META);
        return { fresh, game: yield* workspace.getGame("game-1"), k1: yield* logs.get("k1"), k2: yield* logs.get("k2"), result };
      }),
    );
    expect(out.result).toEqual({ _tag: "deck-missing" });
    expect(out.fresh).toEqual({ _tag: "deck-missing" });
    expect(Option.isNone(out.game)).toBe(true);
    expect(Option.getOrNull(out.k1)?.status).toBe("pending");
    expect(Option.isNone(out.k2)).toBe(true);
  });

  it("writes exactly one game when a paste races an Inbox assign", async () => {
    const out = await runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        yield* workspace.saveDeck(sampleDeck);
        yield* logs.create(sampleLog("k1"));
        yield* Effect.all([logs.pasteAssign("k1", sampleGame("game-p"), META), logs.assign("k1", sampleGame("game-i"))], {
          concurrency: "unbounded",
        });
        return yield* workspace.listGamesForDeck("deck-1");
      }),
    );
    expect(out).toHaveLength(1);
  });
});

describe("InMemorySyncedLogStore.recordExistingGame", () => {
  const record = (setup: (logs: SyncedLogStoreService, workspace: WorkspaceStoreService) => Effect.Effect<unknown, unknown>) =>
    runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        yield* workspace.saveDeck(sampleDeck);
        yield* setup(logs, workspace);
        const first = yield* logs.recordExistingGame("k1", sampleGame("game-1"));
        const second = yield* logs.recordExistingGame("k1", sampleGame("game-1"));
        const games = yield* workspace.listGamesForDeck("deck-1");
        return { first, games, record: Option.getOrNull(yield* logs.get("k1")), second };
      }),
    );

  it("creates a paste record when the key is new, then skips on a re-run", async () => {
    const out = await record(() => Effect.void);
    expect([out.first, out.second]).toEqual(["recorded", "skipped"]);
    expect(out.record).toEqual(pastedSyncedLog("k1", sampleGame("game-1"), 1_000));
    expect(out.games).toHaveLength(0);
  });

  it.each(["pending", "dismissed"] as const)("assigns a %s record to the game", async (status) => {
    const out = await record((logs) => logs.create(sampleLog("k1", status)));
    expect([out.first, out.second]).toEqual(["recorded", "skipped"]);
    expect(out.record).toMatchObject({ gameId: "game-1", origin: "tracker", rawLog: null, status: "assigned" });
  });

  it("reports a duplicate for a record assigned to another game that exists", async () => {
    const out = await record((logs, workspace) =>
      Effect.zipRight(
        Effect.zipRight(workspace.saveDeck(sampleDeck), workspace.saveGame(sampleGame("game-other"))),
        logs.create({ ...sampleLog("k1", "assigned"), gameId: "game-other", rawLog: null }),
      ),
    );
    expect([out.first, out.second]).toEqual(["duplicate", "duplicate"]);
    expect(out.record?.gameId).toBe("game-other");
  });

  it("re-points a record assigned to a game whose deck is gone", async () => {
    const out = await record((logs, workspace) =>
      Effect.zipRight(
        workspace.saveGame({ ...sampleGame("game-orphan"), deckId: "deck-gone" }),
        logs.create({ ...sampleLog("k1", "assigned"), gameId: "game-orphan", rawLog: null }),
      ),
    );
    expect([out.first, out.second]).toEqual(["recorded", "skipped"]);
    expect(out.record?.gameId).toBe("game-1");
  });

  it("re-points a record assigned to a game that is gone", async () => {
    const out = await record((logs) => logs.create({ ...sampleLog("k1", "assigned"), gameId: "game-gone", rawLog: null }));
    expect([out.first, out.second]).toEqual(["recorded", "skipped"]);
    expect(out.record?.gameId).toBe("game-1");
  });

  it("reports deck-missing and writes nothing when the incoming game's deck is gone", async () => {
    const out = await runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        yield* logs.create(sampleLog("k2"));
        const fresh = yield* logs.recordExistingGame("k1", sampleGame("game-1"));
        const pending = yield* logs.recordExistingGame("k2", sampleGame("game-2"));
        return { fresh, k1: Option.getOrNull(yield* logs.get("k1")), k2: Option.getOrNull(yield* logs.get("k2")), pending };
      }),
    );
    expect([out.fresh, out.pending]).toEqual(["deck-missing", "deck-missing"]);
    expect(out.k1).toBeNull();
    expect(out.k2?.status).toBe("pending");
  });
});


describe("InMemorySyncedLogStore.importAssign", () => {
  const importTwice = (setup: (logs: SyncedLogStoreService, workspace: WorkspaceStoreService) => Effect.Effect<unknown, unknown>) =>
    runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        yield* workspace.saveDeck(sampleDeck);
        yield* setup(logs, workspace);
        const first = yield* logs.importAssign("k1", sampleGame("game-1"));
        const second = yield* logs.importAssign("k1", { ...sampleGame("game-1"), opponentName: "Renamed" });
        const game = Option.getOrNull(yield* workspace.getGame("game-1"));
        return { first, game, record: Option.getOrNull(yield* logs.get("k1")), second };
      }),
    );

  it("writes the game and a paste record when the key is new, and re-imports the same game", async () => {
    const out = await importTwice(() => Effect.void);
    expect([out.first, out.second]).toEqual(["imported", "imported"]);
    expect(out.game?.opponentName).toBe("Renamed");
    expect(out.record).toEqual(pastedSyncedLog("k1", sampleGame("game-1"), 1_000));
  });

  it.each(["pending", "dismissed"] as const)("writes the game and assigns a %s record", async (status) => {
    const out = await importTwice((logs) => logs.create(sampleLog("k1", status)));
    expect(out.first).toBe("imported");
    expect(out.game).not.toBeNull();
    expect(out.record).toMatchObject({ gameId: "game-1", origin: "tracker", rawLog: null, status: "assigned" });
  });

  it("writes no game when the log is assigned to another live game", async () => {
    const out = await importTwice((logs, workspace) =>
      Effect.zipRight(
        workspace.saveGame(sampleGame("game-other")),
        logs.create({ ...sampleLog("k1", "assigned"), gameId: "game-other", rawLog: null }),
      ),
    );
    expect([out.first, out.second]).toEqual(["duplicate", "duplicate"]);
    expect(out.game).toBeNull();
    expect(out.record?.gameId).toBe("game-other");
  });

  it.each([
    ["is gone", () => Effect.void],
    ["has lost its deck", (workspace: WorkspaceStoreService) => workspace.saveGame({ ...sampleGame("game-old"), deckId: "deck-gone" })],
  ])("heals a record whose game %s", async (_label, seedOld) => {
    const out = await importTwice((logs, workspace) =>
      Effect.zipRight(seedOld(workspace), logs.create({ ...sampleLog("k1", "assigned"), gameId: "game-old", rawLog: null })),
    );
    expect([out.first, out.second]).toEqual(["imported", "imported"]);
    expect(out.game).not.toBeNull();
    expect(out.record?.gameId).toBe("game-1");
  });

  it("reports deck-missing and writes nothing when the game's deck is gone", async () => {
    const out = await runWithWorkspace(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        const result = yield* logs.importAssign("k1", sampleGame("game-1"));
        return { game: Option.getOrNull(yield* workspace.getGame("game-1")), record: Option.getOrNull(yield* logs.get("k1")), result };
      }),
    );
    expect(out.result).toBe("deck-missing");
    expect(out.game).toBeNull();
    expect(out.record).toBeNull();
  });
});

describe("InMemorySyncedLogStore.dismissAssigned", () => {
  const assignedTo = (gameId: string): SyncedLog => ({
    ...sampleLog("k1", "assigned"),
    deckHint: DECK_HINT,
    gameId,
    rawLog: null,
  });

  it("dismisses a record still assigned to the deleted game and clears its game and deck hint", async () => {
    const { store } = await recordingStore();
    await Effect.runPromise(store.create(assignedTo("game-1")));
    expect(await Effect.runPromise(store.dismissAssigned("k1", "game-1"))).toBe("dismissed");
    const after = Option.getOrNull(await Effect.runPromise(store.get("k1")));
    expect(after).toMatchObject({ deckHint: null, gameId: null, rawLog: null, status: "dismissed" });
  });

  it("leaves a record re-pointed at another game untouched", async () => {
    const { store } = await recordingStore();
    await Effect.runPromise(store.create(assignedTo("game-2")));
    expect(await Effect.runPromise(store.dismissAssigned("k1", "game-1"))).toBe("not-assigned");
    expect(Option.getOrNull(await Effect.runPromise(store.get("k1")))).toEqual(assignedTo("game-2"));
  });

  it.each(["pending", "dismissed"] as const)("reports not-assigned for a %s record", async (status) => {
    const { store } = await recordingStore();
    await Effect.runPromise(store.create(sampleLog("k1", status)));
    expect(await Effect.runPromise(store.dismissAssigned("k1", "game-1"))).toBe("not-assigned");
    expect(Option.getOrNull(await Effect.runPromise(store.get("k1")))?.status).toBe(status);
  });

  it("reports not-assigned for a missing record", async () => {
    const { store } = await recordingStore();
    expect(await Effect.runPromise(store.dismissAssigned("k1", "game-1"))).toBe("not-assigned");
  });
});
