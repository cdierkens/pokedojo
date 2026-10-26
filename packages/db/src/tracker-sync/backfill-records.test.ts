import type { Deck, Game, SyncedLog } from "@pokedojo/types";

import {
  InMemorySyncedLogStoreLayer,
  InMemoryWorkspaceStoreLayer,
  SyncedLogStore,
  SyncedLogStoreError,
  WorkspaceDirectory,
  WorkspaceStore,
  WorkspaceStoreError,
} from "@pokedojo/logic";
import { Context, Effect, Layer, Option } from "effect";
import { describe, expect, it } from "vitest";

import { BackfillFailure, type BackfillReport, backfillSyncedLogRecords, type WorkspaceStores } from "./backfill-records.js";
import { battleLogKey } from "./log-key.js";

const sampleGame = (id: string, rawLog: string): Game => ({
  createdAt: 1_000,
  deckId: "deck-1",
  deckVersionId: "version-1",
  id,
  localPlayerName: "me",
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "Opponent",
  rawLog,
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

const trackerLog = (rawLog: string, status: SyncedLog["status"], gameId: null | string = null): SyncedLog => ({
  appVersion: "1.4.0",
  deckHint: null,
  gameId,
  id: battleLogKey(rawLog),
  origin: "tracker",
  parseError: null,
  playerName: "me",
  preview: null,
  rawLog: status === "pending" ? rawLog : null,
  receivedAt: 1,
  savedAt: 1,
  status,
  tokenId: "token-1",
});

const InMemoryStores = InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer));

// One in-memory workspace per uid, built once and reused across runs.
const buildWorkspaces = (seeds: Record<string, Effect.Effect<unknown, unknown, WorkspaceStores>>) =>
  Effect.gen(function* () {
    const contexts = new Map<string, Context.Context<WorkspaceStores>>();
    for (const [uid, seed] of Object.entries(seeds)) {
      const context = yield* Layer.build(InMemoryStores);
      yield* Effect.provide(seed, context);
      contexts.set(uid, context);
    }
    return contexts;
  });

const seedGames = (games: readonly Game[], logs: readonly SyncedLog[] = []) =>
  Effect.gen(function* () {
    const workspace = yield* WorkspaceStore;
    const store = yield* SyncedLogStore;
    yield* workspace.saveDeck(sampleDeck);
    for (const game of games) yield* workspace.saveGame(game);
    for (const log of logs) yield* store.create(log);
  });

const layerOf = (contexts: Map<string, Context.Context<WorkspaceStores>>, uid: string) => {
  const context = contexts.get(uid);
  return context === undefined
    ? Layer.fail(new WorkspaceStoreError({ message: `no workspace ${uid}` }))
    : Layer.succeedContext(context);
};

const directoryOf = (uids: readonly string[]) => Layer.succeed(WorkspaceDirectory, { listUids: Effect.succeed(uids) });

const runBackfill = (
  contexts: Map<string, Context.Context<WorkspaceStores>>,
  options: { readonly dryRun: boolean; readonly uid?: string },
) =>
  backfillSyncedLogRecords({
    dryRun: options.dryRun,
    storesFor: (uid) => layerOf(contexts, uid),
    uid: Option.fromNullable(options.uid),
  }).pipe(Effect.provide(directoryOf([...contexts.keys()])));

const recordOf = (contexts: Map<string, Context.Context<WorkspaceStores>>, uid: string, rawLog: string) =>
  Effect.flatMap(SyncedLogStore, (store) => store.get(battleLogKey(rawLog))).pipe(
    Effect.map(Option.getOrNull),
    Effect.provide(layerOf(contexts, uid)),
  );

const counts = (report: BackfillReport) => ({
  duplicates: report.duplicates,
  failed: report.failed,
  orphaned: report.orphaned,
  recorded: report.recorded,
  scanned: report.scanned,
  skipped: report.skipped,
  workspaces: report.workspaces,
});

describe("backfillSyncedLogRecords", () => {
  it("records every game across workspaces, then skips them all on a re-run", async () => {
    const out = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const contexts = yield* buildWorkspaces({
            "uid-a": seedGames([sampleGame("a1", "log a1"), sampleGame("a2", "log a2")]),
            "uid-b": seedGames([sampleGame("b1", "log b1")], [trackerLog("log b1", "pending")]),
          });
          const first = yield* runBackfill(contexts, { dryRun: false });
          const second = yield* runBackfill(contexts, { dryRun: false });
          return { b1: yield* recordOf(contexts, "uid-b", "log b1"), first, second };
        }),
      ),
    );
    expect(counts(out.first)).toEqual({ duplicates: 0, failed: 0, orphaned: 0, recorded: 3, scanned: 3, skipped: 0, workspaces: 2 });
    expect(counts(out.second)).toEqual({ duplicates: 0, failed: 0, orphaned: 0, recorded: 0, scanned: 3, skipped: 3, workspaces: 2 });
    expect(out.b1).toMatchObject({ gameId: "b1", origin: "tracker", rawLog: null, status: "assigned" });
  });

  it("dry-run reports what would be recorded and writes nothing", async () => {
    const out = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const contexts = yield* buildWorkspaces({
            "uid-a": seedGames(
              [
                sampleGame("a1", "log a1"),
                sampleGame("a2", "log a2"),
                sampleGame("a3", "log a3"),
                // A log pasted twice before duplicate detection: only one game takes the record.
                sampleGame("a4", "log a1"),
              ],
              [trackerLog("log a2", "assigned", "a2"), trackerLog("log a3", "assigned", "gone")],
            ),
          });
          const dry = yield* runBackfill(contexts, { dryRun: true });
          const a1 = yield* recordOf(contexts, "uid-a", "log a1");
          const a3 = yield* recordOf(contexts, "uid-a", "log a3");
          const real = yield* runBackfill(contexts, { dryRun: false });
          return { a1, a3, dry, real };
        }),
      ),
    );
    expect(counts(out.dry)).toEqual({ duplicates: 1, failed: 0, orphaned: 0, recorded: 2, scanned: 4, skipped: 1, workspaces: 1 });
    expect(out.dry.duplicateGames).toEqual([{ gameId: "a4", uid: "uid-a" }]);
    expect(out.a1).toBeNull();
    expect(out.a3?.gameId).toBe("gone");
    expect(counts(out.real)).toEqual(counts(out.dry));
  });

  it("records the oldest of two games with the same log and reports the other as a duplicate", async () => {
    const out = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const contexts = yield* buildWorkspaces({
            "uid-a": seedGames([
              { ...sampleGame("z-old", "log shared"), createdAt: 500 },
              { ...sampleGame("a-new", "log shared"), createdAt: 2_000 },
            ]),
          });
          const dry = yield* runBackfill(contexts, { dryRun: true });
          const first = yield* runBackfill(contexts, { dryRun: false });
          const second = yield* runBackfill(contexts, { dryRun: false });
          return { dry, first, record: yield* recordOf(contexts, "uid-a", "log shared"), second };
        }),
      ),
    );
    for (const report of [out.dry, out.first]) {
      expect(counts(report)).toEqual({ duplicates: 1, failed: 0, orphaned: 0, recorded: 1, scanned: 2, skipped: 0, workspaces: 1 });
      expect(report.duplicateGames).toEqual([{ gameId: "a-new", uid: "uid-a" }]);
    }
    expect(out.record?.gameId).toBe("z-old");
    expect(counts(out.second)).toEqual({ duplicates: 1, failed: 0, orphaned: 0, recorded: 0, scanned: 2, skipped: 1, workspaces: 1 });
  });

  it("keeps a record linked to a newer live game and reports the older game as a duplicate", async () => {
    const out = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const contexts = yield* buildWorkspaces({
            "uid-a": seedGames(
              [
                { ...sampleGame("a-old", "log shared"), createdAt: 500 },
                { ...sampleGame("z-new", "log shared"), createdAt: 2_000 },
              ],
              [trackerLog("log shared", "assigned", "z-new")],
            ),
          });
          const dry = yield* runBackfill(contexts, { dryRun: true });
          const real = yield* runBackfill(contexts, { dryRun: false });
          return { dry, real, record: yield* recordOf(contexts, "uid-a", "log shared") };
        }),
      ),
    );
    for (const report of [out.dry, out.real]) {
      expect(counts(report)).toEqual({ duplicates: 1, failed: 0, orphaned: 0, recorded: 0, scanned: 2, skipped: 1, workspaces: 1 });
      expect(report.duplicateGames).toEqual([{ gameId: "a-old", uid: "uid-a" }]);
    }
    expect(out.record?.gameId).toBe("z-new");
  });

  it("reports a game whose deck is gone as orphaned and lets the next live game take the record", async () => {
    const out = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const contexts = yield* buildWorkspaces({
            "uid-a": seedGames([
              { ...sampleGame("a-old", "log shared"), createdAt: 500, deckId: "deck-gone" },
              { ...sampleGame("z-new", "log shared"), createdAt: 2_000 },
            ]),
          });
          const dry = yield* runBackfill(contexts, { dryRun: true });
          const dryRecord = yield* recordOf(contexts, "uid-a", "log shared");
          const real = yield* runBackfill(contexts, { dryRun: false });
          return { dry, dryRecord, real, record: yield* recordOf(contexts, "uid-a", "log shared") };
        }),
      ),
    );
    for (const report of [out.dry, out.real]) {
      expect(counts(report)).toEqual({ duplicates: 0, failed: 0, orphaned: 1, recorded: 1, scanned: 2, skipped: 0, workspaces: 1 });
      expect(report.orphanedGames).toEqual([{ gameId: "a-old", uid: "uid-a" }]);
    }
    expect(out.dryRecord).toBeNull();
    expect(out.record?.gameId).toBe("z-new");
  });

  it("reports the game docs each workspace couldn't decode", async () => {
    const report = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const contexts = yield* buildWorkspaces({ "uid-a": seedGames([sampleGame("a1", "log a1")]) });
          const a = contexts.get("uid-a");
          if (a === undefined) return yield* Effect.die("uid-a not seeded");
          const workspace = Context.get(a, WorkspaceStore);
          contexts.set(
            "uid-a",
            Context.add(a, WorkspaceStore, {
              ...workspace,
              listGames: Effect.map(workspace.listGames, (listing) => ({ ...listing, undecodable: 2 })),
            }),
          );
          return yield* runBackfill(contexts, { dryRun: true });
        }),
      ),
    );
    expect(report).toMatchObject({ scanned: 1, undecodable: 2 });
  });

  it("limits the run to one uid", async () => {
    const report = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const contexts = yield* buildWorkspaces({
            "uid-a": seedGames([sampleGame("a1", "log a1")]),
            "uid-b": seedGames([sampleGame("b1", "log b1")]),
          });
          return yield* runBackfill(contexts, { dryRun: false, uid: "uid-b" });
        }),
      ),
    );
    expect(counts(report)).toEqual({ duplicates: 0, failed: 0, orphaned: 0, recorded: 1, scanned: 1, skipped: 0, workspaces: 1 });
  });

  it("counts a failing game and a failing workspace without stopping the run", async () => {
    const report = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const contexts = yield* buildWorkspaces({
            "uid-a": seedGames([sampleGame("a1", "log a1"), sampleGame("a2", "log a2")]),
            "uid-b": seedGames([]),
          });
          const a = contexts.get("uid-a");
          if (a === undefined) return yield* Effect.die("uid-a not seeded");
          const logs = Context.get(a, SyncedLogStore);
          contexts.set(
            "uid-a",
            Context.add(a, SyncedLogStore, {
              ...logs,
              recordExistingGame: (logKey, game) =>
                game.id === "a2"
                  ? Effect.fail(new SyncedLogStoreError({ message: "down" }))
                  : logs.recordExistingGame(logKey, game),
            }),
          );
          return yield* backfillSyncedLogRecords({
            dryRun: false,
            storesFor: (uid) =>
              uid === "uid-b"
                ? Layer.fail(new SyncedLogStoreError({ message: "bad uid" }))
                : layerOf(contexts, uid),
            uid: Option.none(),
          }).pipe(Effect.provide(directoryOf(["uid-a", "uid-b"])));
        }),
      ),
    );
    expect(counts(report)).toEqual({ duplicates: 0, failed: 2, orphaned: 0, recorded: 1, scanned: 2, skipped: 0, workspaces: 2 });
    expect(report.failures).toEqual([
      new BackfillFailure({ gameId: "a2", message: "down", uid: "uid-a" }),
      new BackfillFailure({ gameId: null, message: "bad uid", uid: "uid-b" }),
    ]);
    expect(report.failures.map((failure) => failure._tag)).toEqual(["BackfillFailure", "BackfillFailure"]);
  });
});
