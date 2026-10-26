import type { Deck, DeckVersion, SyncedLog } from "@pokedojo/types";

import {
  InMemorySyncedLogStoreLayer,
  InMemoryWorkspaceStoreLayer,
  SyncedLogStore,
  SyncedLogStoreError,
  WorkspaceStore,
} from "@pokedojo/logic";
import { Cause, Effect, Exit, Layer, Option, Ref } from "effect";
import { describe, expect, it } from "vitest";

import { assignSyncedLogs, dismissSyncedLogs } from "./assign-synced-logs";

const RAW_LOG = `Setup
Opponent chose tails for the opening coin flip.
me won the coin toss.
me decided to go first.
me drew 7 cards for the opening hand.
- 7 drawn cards.
   • Slowpoke, Slowking, Ultra Ball, Basic Psychic Energy, Basic Psychic Energy, Poké Pad, Kyurem
Opponent drew 7 cards for the opening hand.
- 7 drawn cards.
me played Slowpoke to the Active Spot.
Opponent played Snorunt to the Active Spot.

me's Turn
me drew Basic Psychic Energy.
me ended their turn.

Opponent's Turn
Opponent drew a card.
Opponent ended their turn.

me's Turn
me drew Slowking.
me evolved Slowpoke to Slowking in the Active Spot.
me's Slowking used Seek Inspiration on Opponent's Snorunt for 110 damage.
Opponent's Snorunt was Knocked Out!
me took a Prize card.
All Prize cards taken. me wins.
`;

const AMBIGUOUS_LOG = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew a card.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun ended their turn.
`;

const SINGLE_PLAYER_LOG = `Setup
cdierkens chose tails for the opening coin flip.
cdierkens decided to go first.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens played Applin to the Active Spot.
`;

const deck: Deck = {
  archetype: null,
  createdAt: 1_000,
  currentVersionId: "v-3000",
  format: "TEF-30C",
  id: "deck-1",
  name: "Deck",
  notes: "",
  parentDeckId: null,
  ruleset: { id: "standard", label: "Standard" },
  updatedAt: 3_000,
};

const version = (id: string, createdAt: number): DeckVersion => ({
  changeNote: null,
  createdAt,
  deckId: deck.id,
  decklist: { sections: [] },
  id,
});

const syncedLog = (id: string, overrides: Partial<SyncedLog> = {}): SyncedLog => ({
  appVersion: "1.4.0",
  deckHint: null,
  gameId: null,
  id,
  origin: "tracker",
  parseError: null,
  playerName: null,
  preview: null,
  rawLog: RAW_LOG,
  receivedAt: 2_500,
  savedAt: 2_000,
  status: "pending",
  tokenId: "token-1",
  ...overrides,
});

const layer = InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer));

interface SeedOptions {
  readonly logs: readonly SyncedLog[];
  readonly versions?: readonly DeckVersion[];
}

const seed = (options: SeedOptions) =>
  Effect.gen(function* () {
    const workspace = yield* WorkspaceStore;
    const logs = yield* SyncedLogStore;
    yield* workspace.saveDeck(deck);
    for (const v of options.versions ?? [version("v-1000", 1_000), version("v-3000", 3_000)]) {
      yield* workspace.saveDeckVersion(v);
    }
    for (const log of options.logs) yield* logs.create(log);
  });

const state = Effect.gen(function* () {
  const workspace = yield* WorkspaceStore;
  const logs = yield* SyncedLogStore;
  return { games: yield* workspace.listGamesForDeck(deck.id), pending: yield* logs.listPending };
});

const run = <A, E>(program: Effect.Effect<A, E, SyncedLogStore | WorkspaceStore>) =>
  Effect.runPromise(program.pipe(Effect.provide(layer)));

const assignOne = (log: SyncedLog, localPlayerName?: string, options: Partial<SeedOptions> = {}) =>
  run(
    Effect.gen(function* () {
      yield* seed({ logs: [log], ...options });
      const outcomes = yield* assignSyncedLogs({
        deckId: deck.id,
        profiles: [],
        rows: [{ localPlayerName, logKey: log.id }],
      });
      const logs = yield* SyncedLogStore;
      return { outcome: outcomes[0], record: Option.getOrNull(yield* logs.get(log.id)), ...(yield* state) };
    }),
  );

describe("assignSyncedLogs", () => {
  it("assigns on the version current at savedAt and dates the game at savedAt", async () => {
    const result = await assignOne(syncedLog("k1"));
    expect(result.outcome).toEqual({ _tag: "assigned", gameId: result.games[0]?.id, logKey: "k1" });
    expect(result.games[0]).toMatchObject({
      createdAt: 2_000,
      deckVersionId: "v-1000",
      localPlayerName: "me",
      opponentName: "Opponent",
      rawLog: RAW_LOG,
    });
    expect(result.pending).toHaveLength(0);
  });

  it("keeps the tracker deck hint on the assigned record", async () => {
    const deckHint = {
      archetype: { cards: ["sharpedo", "toxtricity"], id: "limitless:354/1", label: "Sharpedo Toxtricity" },
      decklist: "Pokémon: 4\n\nTrainer: 4\n\nEnergy: 4\n\nTotal Cards: 12\n",
      format: "TEF-30C",
      identity: null,
      opponentArchetype: null,
    };
    const result = await assignOne(syncedLog("k1", { deckHint }));
    expect(result.outcome?._tag).toBe("assigned");
    expect(result.record).toMatchObject({ deckHint, rawLog: null, status: "assigned" });
  });

  it("falls back to the oldest version and clamps a future savedAt to now", async () => {
    const before = Date.now();
    const early = await assignOne(syncedLog("early", { savedAt: 10 }));
    expect(early.games[0]?.deckVersionId).toBe("v-1000");
    const future = await assignOne(syncedLog("future", { savedAt: before + 3_600_000 }));
    expect(future.games[0]?.deckVersionId).toBe("v-3000");
    expect(future.games[0]?.createdAt).toBeGreaterThanOrEqual(before);
    expect(future.games[0]?.createdAt).toBeLessThanOrEqual(Date.now());
  });

  it("prefers the deck's current version among versions created at the same time", async () => {
    const result = await assignOne(syncedLog("k1"), undefined, {
      versions: [version("v-3000", 1_000), version("v-zzz", 1_000)],
    });
    expect(result.games[0]?.deckVersionId).toBe("v-3000");
  });

  it("uses the deck's current version when the deck has no versions", async () => {
    const result = await assignOne(syncedLog("k1"), undefined, { versions: [] });
    expect(result.games[0]?.deckVersionId).toBe("v-3000");
  });

  it("uses the row's local player when the log names them", async () => {
    const result = await assignOne(syncedLog("k1", { rawLog: AMBIGUOUS_LOG }), "Izunzun");
    expect(result.outcome?._tag).toBe("assigned");
    expect(result.games[0]).toMatchObject({ localPlayerName: "Izunzun", opponentName: "cdierkens" });
  });

  it("re-asks when the row's local player is not in the log", async () => {
    const result = await assignOne(syncedLog("k1", { rawLog: AMBIGUOUS_LOG }), "nobody");
    expect(result.outcome).toEqual({ _tag: "ambiguous", logKey: "k1", names: ["cdierkens", "Izunzun"] });
    expect(result.games).toHaveLength(0);
  });

  it("uses the preview's side when the row names none", async () => {
    const preview = {
      localPlayerName: "cdierkens",
      opponentArchetypeDetected: null,
      opponentName: "Izunzun",
      players: ["cdierkens", "Izunzun"],
      winner: null,
    };
    const result = await assignOne(syncedLog("k1", { preview, rawLog: AMBIGUOUS_LOG }));
    expect(result.games[0]).toMatchObject({ localPlayerName: "cdierkens", opponentName: "Izunzun" });
  });

  it("returns the names for an ambiguous log and leaves it pending", async () => {
    const result = await assignOne(syncedLog("k1", { rawLog: AMBIGUOUS_LOG }));
    expect(result.outcome).toEqual({ _tag: "ambiguous", logKey: "k1", names: ["cdierkens", "Izunzun"] });
    expect(result.games).toHaveLength(0);
    expect(result.pending.map((log) => log.id)).toEqual(["k1"]);
  });

  it("does not assign logs that are already assigned, dismissed or missing", async () => {
    const outcomes = await run(
      Effect.gen(function* () {
        yield* seed({
          logs: [
            syncedLog("a1", { gameId: "game-0", rawLog: null, status: "assigned" }),
            syncedLog("d1", { rawLog: null, status: "dismissed" }),
          ],
        });
        return yield* assignSyncedLogs({
          deckId: deck.id,
          profiles: [],
          rows: ["a1", "d1", "missing"].map((logKey) => ({ localPlayerName: undefined, logKey })),
        });
      }),
    );
    expect(outcomes.map((outcome) => outcome._tag)).toEqual(["not-assignable", "not-assignable", "not-assignable"]);
  });

  it("does not assign unreadable or single-player logs", async () => {
    expect((await assignOne(syncedLog("bad", { rawLog: "not a log" }))).outcome?._tag).toBe("not-assignable");
    expect((await assignOne(syncedLog("solo", { rawLog: SINGLE_PLAYER_LOG }))).outcome?._tag).toBe("not-assignable");
  });

  it("reports not-assignable when another request assigned the log first", async () => {
    const result = await run(
      Effect.gen(function* () {
        yield* seed({ logs: [syncedLog("k1")] });
        const logs = yield* SyncedLogStore;
        const outcomes = yield* assignSyncedLogs({
          deckId: deck.id,
          profiles: [],
          rows: [{ localPlayerName: undefined, logKey: "k1" }],
        }).pipe(Effect.provideService(SyncedLogStore, { ...logs, assign: () => Effect.succeed("not-pending" as const) }));
        return { outcomes, ...(yield* state) };
      }),
    );
    expect(result.outcomes).toEqual([{ _tag: "not-assignable", logKey: "k1" }]);
    expect(result.games).toHaveLength(0);
  });

  it("reports not-assignable and writes no game when the deck is deleted mid-assign", async () => {
    const result = await run(
      Effect.gen(function* () {
        yield* seed({ logs: [syncedLog("k1")] });
        const logs = yield* SyncedLogStore;
        const workspace = yield* WorkspaceStore;
        const outcomes = yield* assignSyncedLogs({
          deckId: deck.id,
          profiles: [],
          rows: [{ localPlayerName: undefined, logKey: "k1" }],
        }).pipe(
          Effect.provideService(SyncedLogStore, {
            ...logs,
            assign: (logKey, game) =>
              workspace.deleteDeck(deck.id).pipe(Effect.orDie, Effect.zipRight(logs.assign(logKey, game))),
          }),
        );
        return { outcomes, ...(yield* state) };
      }),
    );
    expect(result.outcomes).toEqual([{ _tag: "not-assignable", logKey: "k1" }]);
    expect(result.games).toHaveLength(0);
    expect(result.pending.map((log) => log.id)).toEqual(["k1"]);
  });

  it("handles each row independently in a bulk assign", async () => {
    const result = await run(
      Effect.gen(function* () {
        yield* seed({
          logs: [syncedLog("good"), syncedLog("bad", { rawLog: "not a log" }), syncedLog("amb", { rawLog: AMBIGUOUS_LOG })],
        });
        const outcomes = yield* assignSyncedLogs({
          deckId: deck.id,
          profiles: [],
          rows: ["good", "bad", "amb"].map((logKey) => ({ localPlayerName: undefined, logKey })),
        });
        return { outcomes, ...(yield* state) };
      }),
    );
    expect(result.outcomes.map((outcome) => outcome._tag)).toEqual(["assigned", "not-assignable", "ambiguous"]);
    expect(result.games).toHaveLength(1);
    expect(result.pending.map((log) => log.id).sort()).toEqual(["amb", "bad"]);
  });

  it("reports failed for a row whose store write fails and keeps the other outcomes", async () => {
    const result = await run(
      Effect.gen(function* () {
        yield* seed({ logs: [syncedLog("good"), syncedLog("boom"), syncedLog("lost")] });
        const logs = yield* SyncedLogStore;
        const down = Effect.fail(new SyncedLogStoreError({ message: "down" }));
        const outcomes = yield* assignSyncedLogs({
          deckId: deck.id,
          profiles: [],
          rows: ["good", "boom", "lost"].map((logKey) => ({ localPlayerName: undefined, logKey })),
        }).pipe(
          Effect.provideService(SyncedLogStore, {
            ...logs,
            assign: (logKey, game) => (logKey === "boom" ? down : logs.assign(logKey, game)),
            get: (logKey) => (logKey === "lost" ? down : logs.get(logKey)),
          }),
        );
        return { outcomes, ...(yield* state) };
      }),
    );
    expect(result.outcomes).toEqual([
      { _tag: "assigned", gameId: result.games[0]?.id, logKey: "good" },
      { _tag: "failed", logKey: "boom" },
      { _tag: "failed", logKey: "lost" },
    ]);
    expect(result.pending.map((log) => log.id).sort()).toEqual(["boom", "lost"]);
  });

  it("works up to six rows at a time and keeps outcomes in input order", async () => {
    const keys = Array.from({ length: 8 }, (_, i) => `k${i}`);
    const result = await run(
      Effect.gen(function* () {
        yield* seed({ logs: keys.map((key) => syncedLog(key)) });
        const logs = yield* SyncedLogStore;
        const inFlight = yield* Ref.make(0);
        const peak = yield* Ref.make(0);
        // Earlier rows read slower, so finishing order is the reverse of input order.
        const get = (logKey: string) =>
          Effect.gen(function* () {
            const now = yield* Ref.updateAndGet(inFlight, (n) => n + 1);
            yield* Ref.update(peak, (p) => Math.max(p, now));
            yield* Effect.sleep(`${(keys.length - keys.indexOf(logKey)) * 5} millis`);
            yield* Ref.update(inFlight, (n) => n - 1);
            return yield* logs.get(logKey);
          });
        const outcomes = yield* assignSyncedLogs({
          deckId: deck.id,
          profiles: [],
          rows: keys.map((logKey) => ({ localPlayerName: undefined, logKey })),
        }).pipe(Effect.provideService(SyncedLogStore, { ...logs, get }));
        return { outcomes, peak: yield* Ref.get(peak) };
      }),
    );
    expect(result.outcomes.map((outcome) => outcome.logKey)).toEqual(keys);
    expect(result.outcomes.every((outcome) => outcome._tag === "assigned")).toBe(true);
    expect(result.peak).toBe(6);
  });

  it("assigns a repeated log key once, with the first row's side", async () => {
    const result = await run(
      Effect.gen(function* () {
        yield* seed({ logs: [syncedLog("amb", { rawLog: AMBIGUOUS_LOG }), syncedLog("k1")] });
        const outcomes = yield* assignSyncedLogs({
          deckId: deck.id,
          profiles: [],
          rows: [
            { localPlayerName: "Izunzun", logKey: "amb" },
            { localPlayerName: undefined, logKey: "k1" },
            { localPlayerName: "cdierkens", logKey: "amb" },
          ],
        });
        return { outcomes, ...(yield* state) };
      }),
    );
    expect(result.outcomes.map((outcome) => [outcome._tag, outcome.logKey])).toEqual([
      ["assigned", "amb"],
      ["assigned", "k1"],
    ]);
    expect(result.games).toHaveLength(2);
    expect(result.games.find((game) => game.rawLog === AMBIGUOUS_LOG)?.localPlayerName).toBe("Izunzun");
  });

  it("fails with WorkshopNotFoundError for a deck outside the workspace", async () => {
    const exit = await Effect.runPromise(
      Effect.exit(assignSyncedLogs({ deckId: "missing", profiles: [], rows: [] })).pipe(Effect.provide(layer)),
    );
    expect(Exit.isFailure(exit) && Cause.isFailType(exit.cause) ? exit.cause.error._tag : null).toBe(
      "WorkshopNotFoundError",
    );
  });
});

describe("dismissSyncedLogs", () => {
  it("dismisses pending logs, clears their raw log and skips the rest", async () => {
    const result = await run(
      Effect.gen(function* () {
        yield* seed({
          logs: [
            syncedLog("p1"),
            syncedLog("p2"),
            syncedLog("a1", { gameId: "game-0", rawLog: null, status: "assigned" }),
            syncedLog("d1", { rawLog: null, status: "dismissed" }),
          ],
        });
        const count = yield* dismissSyncedLogs(["p1", "p1", "a1", "d1", "missing", "p2"]);
        const logs = yield* SyncedLogStore;
        const p1 = yield* logs.get("p1");
        const a1 = yield* logs.get("a1");
        return { a1, count, p1, ...(yield* state) };
      }),
    );
    expect(result.count).toBe(2);
    expect(result.pending).toHaveLength(0);
    expect(result.p1).toMatchObject({ value: { rawLog: null, status: "dismissed" } });
    expect(result.a1).toMatchObject({ value: { gameId: "game-0", status: "assigned" } });
  });

  it("returns 0 for no keys", async () => {
    expect(await run(dismissSyncedLogs([]))).toBe(0);
  });
});
