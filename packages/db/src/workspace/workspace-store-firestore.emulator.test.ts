/**
 * Integration test: the server-side WorkspaceStore adapter round-trips
 * decks, versions and games through a real Firestore emulator under the
 * same `workspaces/{uid}/…` paths the browser adapter uses, and never
 * crosses uid boundaries.
 *
 * Requires FIRESTORE_EMULATOR_HOST (see scripts/with-firebase-emulators.sh).
 * Run via `pnpm test:integration`.
 */
import type { Deck, DeckVersion, Game } from "@pokedojo/types";

import { WorkspaceStore } from "@pokedojo/logic";
import { Effect, Layer, Logger, LogLevel, Option } from "effect";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { FirestoreClient } from "../firestore-client.js";
import { getDb } from "../firestore.js";
import { makeFirestoreWorkspaceStore, WorkspaceStoreLayer } from "./workspace-store-firestore.js";

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;

const db = getDb();
const suffix = randomUUID().slice(0, 8);
const UID_A = `user-a-${suffix}`;
const UID_B = `user-b-${suffix}`;

const storeFor = (uid: string) => makeFirestoreWorkspaceStore(db, uid);

const sampleDeck = (id: string, updatedAt: number): Deck => ({
  archetype: null,
  createdAt: updatedAt,
  currentVersionId: `${id}-v1`,
  format: "TEF-30C",
  id,
  name: `Deck ${id}`,
  notes: "",
  parentDeckId: null,
  ruleset: { id: "standard", label: "Standard" },
  updatedAt,
});

const legacyDeck = (id: string, updatedAt: number) => ({
  archetype: null,
  createdAt: updatedAt,
  currentVersionId: `${id}-v1`,
  format: "standard",
  id,
  name: `Deck ${id}`,
  notes: "",
  parentDeckId: null,
  updatedAt,
});

const sampleVersion = (id: string, deckId: string, createdAt: number): DeckVersion => ({
  changeNote: `note ${id}`,
  createdAt,
  deckId,
  decklist: {
    sections: [
      {
        entries: [
          { count: 4, name: "Slowpoke", ref: { collectorNumber: "1", setCode: "SSP" } },
        ],
        type: "Pokémon",
      },
    ],
  },
  id,
});

const sampleGame = (id: string, deckId: string, createdAt: number): Game => ({
  createdAt,
  deckId,
  deckVersionId: `${deckId}-v1`,
  id,
  localPlayerName: null,
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "TestOpponent",
  rawLog: "Setup",
  summary: {
    firstKnockoutBy: null,
    knockoutsByPlayer: { opponent: 0, self: 0 },
    prizesByPlayer: { opponent: 0, self: 0 },
    totalEntries: 1,
    turnCount: 1,
    winner: "self",
  },
});

async function runCapturingWarnings<A, E>(
  effect: Effect.Effect<A, E>,
): Promise<{ readonly logs: readonly string[]; readonly value: A }> {
  const logs: string[] = [];
  const captureLogger = Logger.make(({ logLevel, message }) => {
    if (logLevel._tag === "Warning") logs.push(String(message));
  });
  const value = await Effect.runPromise(
    effect.pipe(
      Logger.withMinimumLogLevel(LogLevel.Warning),
      Effect.provide(Logger.replace(Logger.defaultLogger, captureLogger)),
    ),
  );
  return { logs, value };
}

describeEmulator("Firestore WorkspaceStore (emulator)", () => {
  it("round-trips a deck and returns none for a missing one", async () => {
    const store = storeFor(UID_A);
    await Effect.runPromise(store.saveDeck(sampleDeck("d1", 100)));

    const loaded = await Effect.runPromise(store.getDeck("d1"));
    expect(Option.isSome(loaded)).toBe(true);
    if (Option.isSome(loaded)) expect(loaded.value.name).toBe("Deck d1");

    expect(Option.isNone(await Effect.runPromise(store.getDeck("missing")))).toBe(true);
  });

  it("writes under the browser adapter's document paths", async () => {
    const store = storeFor(UID_A);
    await Effect.runPromise(store.saveDeck(sampleDeck("path-check", 100)));
    const snap = await db.doc(`workspaces/${UID_A}/decks/path-check`).get();
    expect(snap.exists).toBe(true);
    expect(snap.data()).toMatchObject({ id: "path-check", name: "Deck path-check" });
  });

  it("lists decks newest-updated first and deletes", async () => {
    const store = storeFor(UID_A);
    await Effect.runPromise(store.saveDeck(sampleDeck("older", 200)));
    await Effect.runPromise(store.saveDeck(sampleDeck("newer", 300)));

    const decks = await Effect.runPromise(store.listDecks);
    const ids = decks.map((d) => d.id);
    expect(ids.indexOf("newer")).toBeLessThan(ids.indexOf("older"));

    await Effect.runPromise(store.deleteDeck("older"));
    expect(Option.isNone(await Effect.runPromise(store.getDeck("older")))).toBe(true);
  });

  it("round-trips versions and games for a deck", async () => {
    const store = storeFor(UID_A);
    await Effect.runPromise(store.saveDeck(sampleDeck("d2", 100)));
    await Effect.runPromise(store.saveDeckVersion(sampleVersion("d2-v1", "d2", 100)));
    await Effect.runPromise(store.saveDeckVersion(sampleVersion("d2-v2", "d2", 200)));
    await Effect.runPromise(store.saveGame(sampleGame("d2-g1", "d2", 300)));
    await Effect.runPromise(store.saveGame(sampleGame("d2-g2", "d2", 400)));

    const versions = await Effect.runPromise(store.listVersionsForDeck("d2"));
    expect(versions.map((v) => v.id)).toEqual(["d2-v1", "d2-v2"]);

    const games = await Effect.runPromise(store.listGamesForDeck("d2"));
    expect(games.map((g) => g.id)).toEqual(["d2-g2", "d2-g1"]);

    expect(Option.isSome(await Effect.runPromise(store.getDeckVersion("d2-v1")))).toBe(true);
    expect(Option.isSome(await Effect.runPromise(store.getGame("d2-g1")))).toBe(true);

    await Effect.runPromise(store.deleteGame("d2-g1"));
    await Effect.runPromise(store.deleteDeckVersion("d2-v1"));
    expect(Option.isNone(await Effect.runPromise(store.getGame("d2-g1")))).toBe(true);
    expect(Option.isNone(await Effect.runPromise(store.getDeckVersion("d2-v1")))).toBe(true);
  });

  it("lists every game in the workspace, including one whose deck is gone", async () => {
    const store = storeFor(`list-games-${suffix}`);
    await Effect.runPromise(store.saveGame(sampleGame("lg-1", "d-live", 100)));
    await Effect.runPromise(store.saveGame(sampleGame("lg-2", "d-gone", 200)));
    const games = await Effect.runPromise(store.listGames);
    expect(games).toMatchObject({ undecodable: 0 });
    expect(games.games.map((g) => g.id)).toEqual(["lg-2", "lg-1"]);
  });

  it("counts game docs it can't decode", async () => {
    const uid = `list-games-bad-${suffix}`;
    const store = storeFor(uid);
    await Effect.runPromise(store.saveGame(sampleGame("ok-1", "d-live", 100)));
    await db.doc(`workspaces/${uid}/games/bad-1`).set({ id: "bad-1", rawLog: 42 });
    const games = await Effect.runPromise(store.listGames);
    expect(games.undecodable).toBe(1);
    expect(games.games.map((g) => g.id)).toEqual(["ok-1"]);
  });

  it("migrates a legacy text-only version on read", async () => {
    const store = storeFor(UID_A);
    await db.doc(`workspaces/${UID_A}/versions/legacy-v1`).set({
      changeNote: "legacy",
      createdAt: 100,
      deckId: "legacy",
      decklistText: "Pokémon: 4\n4 Slowpoke SSP 1\n",
      id: "legacy-v1",
    });

    const version = await Effect.runPromise(store.getDeckVersion("legacy-v1"));
    expect(Option.isSome(version)).toBe(true);
    if (Option.isSome(version)) {
      expect(version.value.decklist.sections[0]?.entries[0]).toMatchObject({
        count: 4,
        name: "Slowpoke",
      });
    }
  });

  it("fails a single read with WorkspaceStoreError on a malformed document", async () => {
    const store = storeFor(UID_A);
    await db.doc(`workspaces/${UID_A}/decks/malformed`).set({ id: "malformed", name: 42 });

    const result = await Effect.runPromise(Effect.either(store.getDeck("malformed")));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left._tag).toBe("WorkspaceStoreError");
  });

  it("reads a legacy format enum as Standard with no window", async () => {
    const store = storeFor(UID_A);
    await db.doc(`workspaces/${UID_A}/decks/legacy-deck`).set(legacyDeck("legacy-deck", 100));

    const loaded = await Effect.runPromise(store.getDeck("legacy-deck"));
    expect(Option.isSome(loaded)).toBe(true);
    if (Option.isSome(loaded)) {
      expect(loaded.value.ruleset).toEqual({ id: "standard", label: "Standard" });
      expect(loaded.value.format).toBeNull();
    }
  });

  it("saves a legacy-read deck back in the current shape", async () => {
    const store = storeFor(UID_A);
    await db.doc(`workspaces/${UID_A}/decks/legacy-save`).set(legacyDeck("legacy-save", 100));

    const loaded = await Effect.runPromise(store.getDeck("legacy-save"));
    expect(Option.isSome(loaded)).toBe(true);
    if (Option.isNone(loaded)) return;

    await Effect.runPromise(store.saveDeck(loaded.value));

    const snap = await db.doc(`workspaces/${UID_A}/decks/legacy-save`).get();
    expect(snap.data()).toMatchObject({
      format: null,
      ruleset: { id: "standard", label: "Standard" },
    });
    expect(snap.data()?.format).not.toBe("standard");

    const reread = await Effect.runPromise(store.getDeck("legacy-save"));
    expect(Option.isSome(reread)).toBe(true);
    if (Option.isSome(reread)) {
      expect(reread.value.ruleset).toEqual({ id: "standard", label: "Standard" });
      expect(reread.value.format).toBeNull();
    }
  });

  it("fails a single read of an ambiguous legacy/current deck", async () => {
    const store = storeFor(UID_A);
    await db.doc(`workspaces/${UID_A}/decks/ambiguous`).set({
      ...legacyDeck("ambiguous", 100),
      ruleset: { id: "standard", label: "Standard" },
    });

    const result = await Effect.runPromise(Effect.either(store.getDeck("ambiguous")));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left._tag).toBe("WorkspaceStoreError");
  });

  it("fails a single read of a deck with neither ruleset nor legacy format", async () => {
    const store = storeFor(UID_A);
    const { format: _format, ...neither } = legacyDeck("neither", 100);
    await db.doc(`workspaces/${UID_A}/decks/neither`).set(neither);

    const result = await Effect.runPromise(Effect.either(store.getDeck("neither")));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left._tag).toBe("WorkspaceStoreError");
  });

  it("drops and warns on ambiguous legacy/current documents in list reads", async () => {
    const store = storeFor(UID_A);
    await Effect.runPromise(store.saveDeck(sampleDeck("good-legacy-list", 500)));
    await db.doc(`workspaces/${UID_A}/decks/ambiguous-list`).set({
      ...legacyDeck("ambiguous-list", 600),
      ruleset: { id: "standard", label: "Standard" },
    });

    const { logs, value } = await runCapturingWarnings(store.listDecks);
    expect(value.map((d) => d.id)).toContain("good-legacy-list");
    expect(value.map((d) => d.id)).not.toContain("ambiguous-list");
    expect(logs.some((l) => l.includes("ambiguous-list"))).toBe(true);
  });

  it("drops and warns on malformed documents in list reads", async () => {
    const store = storeFor(UID_A);
    await Effect.runPromise(store.saveDeck(sampleDeck("good-list", 500)));
    await db.doc(`workspaces/${UID_A}/decks/bad-list`).set({ id: "bad-list", name: 42 });

    const { logs, value } = await runCapturingWarnings(store.listDecks);
    expect(value.map((d) => d.id)).toContain("good-list");
    expect(value.map((d) => d.id)).not.toContain("bad-list");
    expect(logs.some((l) => l.includes("bad-list"))).toBe(true);
  });

  it("confines reads and writes to the given uid's subtree", async () => {
    const storeA = storeFor(UID_A);
    const storeB = storeFor(UID_B);
    await Effect.runPromise(storeA.saveDeck(sampleDeck("private-a", 100)));
    await Effect.runPromise(storeA.saveDeckVersion(sampleVersion("private-a-v1", "private-a", 100)));
    await Effect.runPromise(storeA.saveGame(sampleGame("private-a-g1", "private-a", 100)));

    expect(Option.isNone(await Effect.runPromise(storeB.getDeck("private-a")))).toBe(true);
    expect(Option.isNone(await Effect.runPromise(storeB.getDeckVersion("private-a-v1")))).toBe(true);
    expect(Option.isNone(await Effect.runPromise(storeB.getGame("private-a-g1")))).toBe(true);
    expect(await Effect.runPromise(storeB.listDecks)).toEqual([]);
    expect(await Effect.runPromise(storeB.listVersionsForDeck("private-a"))).toEqual([]);
    expect(await Effect.runPromise(storeB.listGamesForDeck("private-a"))).toEqual([]);

    // B deleting A's ids is a no-op against A's data.
    await Effect.runPromise(storeB.deleteDeck("private-a"));
    expect(Option.isSome(await Effect.runPromise(storeA.getDeck("private-a")))).toBe(true);
  });

  it("builds a request-scoped Layer from a uid", async () => {
    const layer = WorkspaceStoreLayer(UID_B).pipe(
      Layer.provide(Layer.succeed(FirestoreClient, { db })),
    );
    const program = Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      yield* store.saveDeck(sampleDeck("via-layer", 100));
      return yield* store.getDeck("via-layer");
    });

    const loaded = await Effect.runPromise(program.pipe(Effect.provide(layer)));
    expect(Option.isSome(loaded)).toBe(true);
    expect(Option.isNone(await Effect.runPromise(storeFor(UID_A).getDeck("via-layer")))).toBe(true);
  });

  it("rejects uids that are not a single path segment", async () => {
    // A slash-bearing uid would otherwise resolve to a document inside UID_A's subtree.
    const escaping = `${UID_A}/decks/escape`;
    const store = storeFor(escaping);

    const write = await Effect.runPromise(Effect.either(store.saveDeck(sampleDeck("x", 1))));
    expect(write._tag).toBe("Left");
    const read = await Effect.runPromise(Effect.either(store.listDecks));
    expect(read._tag).toBe("Left");
    const empty = await Effect.runPromise(Effect.either(storeFor("").listDecks));
    expect(empty._tag).toBe("Left");

    const nested = await db.collection(`workspaces/${UID_A}/decks/escape/decks`).get();
    expect(nested.empty).toBe(true);

    const layer = WorkspaceStoreLayer(escaping).pipe(
      Layer.provide(Layer.succeed(FirestoreClient, { db })),
    );
    const viaLayer = await Effect.runPromise(
      Effect.either(Effect.flatMap(WorkspaceStore, (s) => s.listDecks).pipe(Effect.provide(layer))),
    );
    expect(viaLayer._tag).toBe("Left");
    if (viaLayer._tag === "Left") expect(viaLayer.left._tag).toBe("WorkspaceStoreError");
  });
});
