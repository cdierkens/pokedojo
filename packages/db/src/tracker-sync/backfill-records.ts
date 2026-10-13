/**
 * One-off backfill: gives every existing workspace Game an `assigned` Synced
 * log record, so a tracker re-post of an already-filed log stays out of the
 * Inbox. Idempotent: a re-run skips every Game already recorded. A dry run
 * reads only and reports what a real run would record.
 */
import type { SyncedLogStoreError, WorkspaceStoreError } from "@pokedojo/logic";
import type { Game } from "@pokedojo/types";

import { SyncedLogStore, WorkspaceDirectory, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Either, type Layer, Option, Ref } from "effect";

import { battleLogKey } from "./log-key.js";

/** `gameId` is null when the whole workspace failed (store build or game listing). */
export interface BackfillFailure {
  readonly gameId: null | string;
  readonly message: string;
  readonly uid: string;
}

export interface BackfillOptions {
  readonly dryRun: boolean;
  readonly storesFor: (uid: string) => Layer.Layer<WorkspaceStores, SyncedLogStoreError | WorkspaceStoreError>;
  /** Limit the run to one workspace instead of listing them all. */
  readonly uid: Option.Option<string>;
}

export interface BackfillReport {
  readonly failed: number;
  readonly failures: readonly BackfillFailure[];
  readonly recorded: number;
  readonly scanned: number;
  readonly skipped: number;
  readonly workspaces: number;
}

export type WorkspaceStores = SyncedLogStore | WorkspaceStore;

type GameOutcome = "recorded" | "skipped";

type WorkspaceReport = Omit<BackfillReport, "workspaces">;

const WORKSPACE_CONCURRENCY = 2;
const GAME_CONCURRENCY = 8;

// Mirrors `recordExistingGame` without writing. `claimed` stands in for the
// records earlier Games in this run would have written, so a log filed twice
// counts once, as it does in a real run.
const predictRecord = (
  game: Game,
  claimed: Ref.Ref<ReadonlySet<string>>,
): Effect.Effect<GameOutcome, SyncedLogStoreError | WorkspaceStoreError, WorkspaceStores> =>
  Effect.gen(function* () {
    const logs = yield* SyncedLogStore;
    const workspace = yield* WorkspaceStore;
    const logKey = battleLogKey(game.rawLog);
    const record = yield* logs.get(logKey);
    const linkedGameId = Option.isSome(record) && record.value.status === "assigned" ? record.value.gameId : null;
    if (linkedGameId === game.id) return "skipped";
    if (linkedGameId !== null && Option.isSome(yield* workspace.getGame(linkedGameId))) return "skipped";
    return yield* Ref.modify(claimed, (keys): readonly [GameOutcome, ReadonlySet<string>] =>
      keys.has(logKey) ? ["skipped", keys] : ["recorded", new Set(keys).add(logKey)],
    );
  });

const backfillWorkspace = (
  uid: string,
  options: BackfillOptions,
): Effect.Effect<WorkspaceReport, BackfillFailure> =>
  Effect.gen(function* () {
    const workspace = yield* WorkspaceStore;
    const logs = yield* SyncedLogStore;
    const claimed = yield* Ref.make<ReadonlySet<string>>(new Set());
    const games = yield* workspace.listGames;
    const outcomes = yield* Effect.all(
      games.map((game) =>
        (options.dryRun ? predictRecord(game, claimed) : logs.recordExistingGame(battleLogKey(game.rawLog), game)).pipe(
          Effect.mapError((error): BackfillFailure => ({ gameId: game.id, message: error.message, uid })),
          Effect.either,
        ),
      ),
      { concurrency: GAME_CONCURRENCY },
    );
    const failures = outcomes.flatMap((outcome) => (outcome._tag === "Left" ? [outcome.left] : []));
    const ok = outcomes.flatMap((outcome) => (outcome._tag === "Right" ? [outcome.right] : []));
    return {
      failed: failures.length,
      failures,
      recorded: ok.filter((outcome) => outcome === "recorded").length,
      scanned: games.length,
      skipped: ok.filter((outcome) => outcome === "skipped").length,
    };
  }).pipe(
    Effect.provide(options.storesFor(uid)),
    Effect.mapError((error): BackfillFailure => ({ gameId: null, message: error.message, uid })),
  );

// A failed workspace counts as one failure; the run carries on.
const reportOf = (outcome: Either.Either<WorkspaceReport, BackfillFailure>): WorkspaceReport =>
  Either.match(outcome, {
    onLeft: (failure) => ({ failed: 1, failures: [failure], recorded: 0, scanned: 0, skipped: 0 }),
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
      failed: reports.reduce((sum, report) => sum + report.failed, 0),
      failures: reports.flatMap((report) => report.failures),
      recorded: reports.reduce((sum, report) => sum + report.recorded, 0),
      scanned: reports.reduce((sum, report) => sum + report.scanned, 0),
      skipped: reports.reduce((sum, report) => sum + report.skipped, 0),
      workspaces: uids.length,
    };
  });
