/**
 * One-off backfill: gives every existing workspace Game an `assigned` Synced
 * log record, so a tracker re-post of an already-filed log stays out of the
 * Inbox. Idempotent: a re-run skips every Game already recorded. A dry run
 * reads only and reports what a real run would record. Games sharing a log
 * are processed oldest first, so the oldest live Game takes the record when no
 * live record exists, and the rest are reported as duplicates. A Game whose deck
 * is gone is reported as orphaned and never takes the record.
 */
import type { SyncedLogRecordResult, SyncedLogStoreError, WorkspaceStoreError } from "@pokedojo/logic";
import type { Game } from "@pokedojo/types";

import { SyncedLogStore, WorkspaceDirectory, WorkspaceStore } from "@pokedojo/logic";
import { Data, Effect, Either, type Layer, Option, Ref } from "effect";

import { battleLogKey } from "./log-key.js";

/** A Game the run left unrecorded: its log is on another Game (duplicate) or its deck is gone (orphaned). */
export interface BackfillGameRef {
  readonly gameId: string;
  readonly uid: string;
}

export interface BackfillOptions {
  readonly dryRun: boolean;
  readonly storesFor: (uid: string) => Layer.Layer<WorkspaceStores, SyncedLogStoreError | WorkspaceStoreError>;
  /** Limit the run to one workspace instead of listing them all. */
  readonly uid: Option.Option<string>;
}

export interface BackfillReport {
  readonly duplicateGames: readonly BackfillGameRef[];
  readonly duplicates: number;
  readonly failed: number;
  readonly failures: readonly BackfillFailure[];
  /** Games whose deck is gone; unreachable, so they claim no record. */
  readonly orphaned: number;
  readonly orphanedGames: readonly BackfillGameRef[];
  readonly recorded: number;
  readonly scanned: number;
  readonly skipped: number;
  /** Game docs dropped because they failed to decode; never scanned. */
  readonly undecodable: number;
  readonly workspaces: number;
}

export type WorkspaceStores = SyncedLogStore | WorkspaceStore;

type GameOutcome = SyncedLogRecordResult;

type WorkspaceReport = Omit<BackfillReport, "workspaces">;

/** `gameId` is null when the whole workspace failed (store build or game listing). */
export class BackfillFailure extends Data.TaggedError("BackfillFailure")<{
  readonly gameId: null | string;
  readonly message: string;
  readonly uid: string;
}> {}

const WORKSPACE_CONCURRENCY = 2;
const GAME_CONCURRENCY = 8;

// A Game whose deck is gone counts as gone, as in `recordExistingGame`.
const liveGame = (workspace: WorkspaceStore["Type"], gameId: string): Effect.Effect<boolean, WorkspaceStoreError> =>
  Effect.flatMap(workspace.getGame(gameId), (game) =>
    Option.isNone(game) ? Effect.succeed(false) : Effect.map(workspace.getDeck(game.value.deckId), Option.isSome),
  );

// Oldest first (id breaks ties), so the same Game wins every run.
const byLogKeyOldestFirst = (games: readonly Game[]): readonly (readonly Game[])[] => {
  const groups = new Map<string, Game[]>();
  for (const game of games) {
    const key = battleLogKey(game.rawLog);
    groups.set(key, [...(groups.get(key) ?? []), game]);
  }
  return [...groups.values()].map((group) =>
    [...group].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)),
  );
};

// Mirrors `recordExistingGame` without writing. `claimed` (logKey → gameId)
// stands in for the records earlier Games in this run would have written, so a
// log filed twice counts once, as it does in a real run.
const predictRecord = (
  game: Game,
  claimed: Ref.Ref<ReadonlyMap<string, string>>,
): Effect.Effect<GameOutcome, SyncedLogStoreError | WorkspaceStoreError, WorkspaceStores> =>
  Effect.gen(function* () {
    const logs = yield* SyncedLogStore;
    const workspace = yield* WorkspaceStore;
    const logKey = battleLogKey(game.rawLog);
    const record = yield* logs.get(logKey);
    const linkedGameId = Option.isSome(record) && record.value.status === "assigned" ? record.value.gameId : null;
    // An earlier Game in this run would have taken the record.
    const claimer = (yield* Ref.get(claimed)).get(logKey) ?? linkedGameId;
    if (claimer === game.id) return "skipped";
    if (claimer !== null && (yield* liveGame(workspace, claimer))) return "duplicate";
    if (Option.isNone(yield* workspace.getDeck(game.deckId))) return "deck-missing";
    yield* Ref.update(claimed, (keys) => new Map(keys).set(logKey, game.id));
    return "recorded";
  });

const backfillWorkspace = (
  uid: string,
  options: BackfillOptions,
): Effect.Effect<WorkspaceReport, BackfillFailure> =>
  Effect.gen(function* () {
    const workspace = yield* WorkspaceStore;
    const logs = yield* SyncedLogStore;
    const claimed = yield* Ref.make<ReadonlyMap<string, string>>(new Map());
    const { games, undecodable } = yield* workspace.listGames;
    const recordOne = (game: Game) =>
      (options.dryRun ? predictRecord(game, claimed) : logs.recordExistingGame(battleLogKey(game.rawLog), game)).pipe(
        Effect.mapError((error) => new BackfillFailure({ gameId: game.id, message: error.message, uid })),
        Effect.map((outcome) => ({ gameId: game.id, outcome })),
        Effect.either,
      );
    // Groups run concurrently; Games within a group run in order.
    const grouped = yield* Effect.all(
      byLogKeyOldestFirst(games).map((group) => Effect.forEach(group, recordOne)),
      { concurrency: GAME_CONCURRENCY },
    );
    const outcomes = grouped.flat();
    const failures = outcomes.flatMap((outcome) => (outcome._tag === "Left" ? [outcome.left] : []));
    const ok = outcomes.flatMap((outcome) => (outcome._tag === "Right" ? [outcome.right.outcome] : []));
    const gamesWith = (wanted: GameOutcome) =>
      outcomes.flatMap((outcome) =>
        outcome._tag === "Right" && outcome.right.outcome === wanted ? [{ gameId: outcome.right.gameId, uid }] : [],
      );
    const duplicateGames = gamesWith("duplicate");
    const orphanedGames = gamesWith("deck-missing");
    return {
      duplicateGames,
      duplicates: duplicateGames.length,
      failed: failures.length,
      failures,
      orphaned: orphanedGames.length,
      orphanedGames,
      recorded: ok.filter((outcome) => outcome === "recorded").length,
      scanned: games.length,
      skipped: ok.filter((outcome) => outcome === "skipped").length,
      undecodable,
    };
  }).pipe(
    Effect.provide(options.storesFor(uid)),
    Effect.mapError((error) => new BackfillFailure({ gameId: null, message: error.message, uid })),
  );

// A failed workspace counts as one failure; the run carries on.
const reportOf = (outcome: Either.Either<WorkspaceReport, BackfillFailure>): WorkspaceReport =>
  Either.match(outcome, {
    onLeft: (failure) => ({
      duplicateGames: [],
      duplicates: 0,
      failed: 1,
      failures: [failure],
      orphaned: 0,
      orphanedGames: [],
      recorded: 0,
      scanned: 0,
      skipped: 0,
      undecodable: 0,
    }),
    onRight: (report) => report,
  });

export const backfillSyncedLogRecords = (
  options: BackfillOptions,
): Effect.Effect<BackfillReport, WorkspaceStoreError, WorkspaceDirectory> =>
  Effect.gen(function* () {
    const directory = yield* WorkspaceDirectory;
    const uids = Option.isSome(options.uid) ? [options.uid.value] : yield* directory.listUids;
    const reports = yield* Effect.all(
      uids.map((uid) => backfillWorkspace(uid, options).pipe(Effect.either, Effect.map(reportOf))),
      { concurrency: WORKSPACE_CONCURRENCY },
    );
    return {
      duplicateGames: reports.flatMap((report) => report.duplicateGames),
      duplicates: reports.reduce((sum, report) => sum + report.duplicates, 0),
      failed: reports.reduce((sum, report) => sum + report.failed, 0),
      failures: reports.flatMap((report) => report.failures),
      orphaned: reports.reduce((sum, report) => sum + report.orphaned, 0),
      orphanedGames: reports.flatMap((report) => report.orphanedGames),
      recorded: reports.reduce((sum, report) => sum + report.recorded, 0),
      scanned: reports.reduce((sum, report) => sum + report.scanned, 0),
      skipped: reports.reduce((sum, report) => sum + report.skipped, 0),
      undecodable: reports.reduce((sum, report) => sum + report.undecodable, 0),
      workspaces: uids.length,
    };
  });
