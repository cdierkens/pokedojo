/**
 * `pnpm ops tracker-sync` — Tracker sync maintenance.
 *
 * Usage:
 *   pnpm ops tracker-sync backfill-records [--dry-run] [--uid <uid>]
 *
 * Targets whatever Firestore the env points at (FIRESTORE_EMULATOR_HOST for local).
 * Every run first prints the project, database and emulator host (or "REAL Firestore").
 */
import type { BackfillOptions, BackfillReport } from "@pokedojo/db";

import { Command, Options } from "@effect/cli";
import {
  backfillSyncedLogRecords,
  firestoreDatabaseId,
  firestoreProjectId,
  SyncedLogStoreLive,
  WorkspaceDirectoryLive,
  WorkspaceStoreLive,
} from "@pokedojo/db";
import { Effect, Layer, Option } from "effect";

export interface TrackerBackfillWriter {
  readonly fail: () => void;
  readonly stderr: (text: string) => void;
  readonly stdout: (text: string) => void;
}

export interface TrackerSyncBackfillOptions {
  readonly dryRun: boolean;
  readonly uid: Option.Option<string>;
}

const processWriter: TrackerBackfillWriter = {
  fail: () => {
    process.exitCode = 1;
  },
  stderr: (text) => {
    process.stderr.write(text);
  },
  stdout: (text) => {
    process.stdout.write(text);
  },
};

/** Prints which Firestore the run will hit before it reads or writes anything. */
export const announceTarget = (
  dryRun: boolean,
  stdout: (text: string) => void = processWriter.stdout,
) =>
  Effect.sync(() => {
    const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
    const target = emulatorHost === undefined || emulatorHost === "" ? "REAL Firestore" : `emulator ${emulatorHost}`;
    const verb = dryRun ? "[dry-run] Reading from" : "Writing to";
    stdout(`${verb} project=${firestoreProjectId()} database=${firestoreDatabaseId()} via ${target}\n`);
  });

export const writeBackfillReport = (
  report: BackfillReport,
  dryRun: boolean,
  writer: TrackerBackfillWriter = processWriter,
): void => {
  const recordedLabel = dryRun ? "would record" : "recorded";
  writer.stdout(
    `${dryRun ? "[dry-run] " : ""}workspaces=${report.workspaces} scanned=${report.scanned} ${recordedLabel}=${report.recorded} skipped=${report.skipped} duplicates=${report.duplicates} orphaned=${report.orphaned} undecodable=${report.undecodable} failed=${report.failed}\n`,
  );
  for (const duplicate of report.duplicateGames) {
    writer.stdout(`  duplicate ${duplicate.uid}/${duplicate.gameId}\n`);
  }
  for (const orphan of report.orphanedGames) {
    writer.stdout(`  orphaned ${orphan.uid}/${orphan.gameId} (deck missing)\n`);
  }
  for (const failure of report.failures) {
    writer.stderr(`  failed ${failure.uid}/${failure.gameId ?? "*"}: ${failure.message}\n`);
  }
  if (report.failed > 0) writer.fail();
};

export const runTrackerSyncBackfill = <R, E>(
  options: TrackerSyncBackfillOptions,
  backfill: (options: BackfillOptions) => Effect.Effect<BackfillReport, E, R>,
  writer: TrackerBackfillWriter = processWriter,
): Effect.Effect<void, E, R> =>
  announceTarget(options.dryRun, writer.stdout).pipe(
    Effect.zipRight(
      backfill({
        dryRun: options.dryRun,
        storesFor: (workspaceUid) => Layer.merge(WorkspaceStoreLive(workspaceUid), SyncedLogStoreLive(workspaceUid)),
        uid: options.uid,
      }),
    ),
    Effect.flatMap((report) => Effect.sync(() => writeBackfillReport(report, options.dryRun, writer))),
  );

export const handleTrackerSyncError = (error: { readonly message: string }) =>
  Effect.sync(() => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });

const dryRunOption = Options.boolean("dry-run").pipe(
  Options.withDefault(false),
  Options.withDescription("Read only; report what would be recorded"),
);

const uidOption = Options.text("uid").pipe(
  Options.withDescription("Backfill a single workspace instead of all"),
  Options.optional,
);

export const trackerSyncBackfillCommand = Command.make("backfill-records", {
  dryRun: dryRunOption,
  uid: uidOption,
}).pipe(
  Command.withDescription("Record a synced log for every existing Game so later syncs see them as duplicates"),
  Command.withHandler(({ dryRun, uid }) =>
    runTrackerSyncBackfill(
      { dryRun, uid },
      (options) => backfillSyncedLogRecords(options),
    ).pipe(
      Effect.provide(WorkspaceDirectoryLive),
      Effect.catchAll(handleTrackerSyncError),
    ),
  ),
);

export const trackerSyncCommand = Command.make("tracker-sync").pipe(
  Command.withDescription("Tracker log sync maintenance"),
  Command.withSubcommands([trackerSyncBackfillCommand]),
);
