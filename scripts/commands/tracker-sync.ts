/**
 * `pnpm ops tracker-sync` — Tracker sync maintenance.
 *
 * Usage:
 *   pnpm ops tracker-sync backfill-records [--dry-run] [--uid <uid>]
 *
 * Targets whatever Firestore the env points at (FIRESTORE_EMULATOR_HOST for local).
 * Every run first prints the project, database and emulator host (or "REAL Firestore").
 */
import { Command, Options } from "@effect/cli";
import {
  backfillSyncedLogRecords,
  firestoreDatabaseId,
  firestoreProjectId,
  SyncedLogStoreLive,
  WorkspaceDirectoryLive,
  WorkspaceStoreLive,
} from "@pokedojo/db";
import { Effect, Layer } from "effect";

/** Prints which Firestore the run will hit before it reads or writes anything. */
const announceTarget = (dryRun: boolean) =>
  Effect.sync(() => {
    const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
    const target = emulatorHost === undefined || emulatorHost === "" ? "REAL Firestore" : `emulator ${emulatorHost}`;
    const verb = dryRun ? "[dry-run] Reading from" : "Writing to";
    process.stdout.write(`${verb} project=${firestoreProjectId()} database=${firestoreDatabaseId()} via ${target}\n`);
  });

const dryRunOption = Options.boolean("dry-run").pipe(
  Options.withDefault(false),
  Options.withDescription("Read only; report what would be recorded"),
);

const uidOption = Options.text("uid").pipe(
  Options.withDescription("Backfill a single workspace instead of all"),
  Options.optional,
);

const backfillCommand = Command.make("backfill-records", { dryRun: dryRunOption, uid: uidOption }).pipe(
  Command.withDescription("Record a synced log for every existing Game so later syncs see them as duplicates"),
  Command.withHandler(({ dryRun, uid }) =>
    announceTarget(dryRun).pipe(
      Effect.zipRight(
        backfillSyncedLogRecords({
          dryRun,
          storesFor: (workspaceUid) => Layer.merge(WorkspaceStoreLive(workspaceUid), SyncedLogStoreLive(workspaceUid)),
          uid,
        }),
      ),
      Effect.provide(WorkspaceDirectoryLive),
      Effect.flatMap((report) =>
        Effect.sync(() => {
          const recordedLabel = dryRun ? "would record" : "recorded";
          process.stdout.write(
            `${dryRun ? "[dry-run] " : ""}workspaces=${report.workspaces} scanned=${report.scanned} ${recordedLabel}=${report.recorded} skipped=${report.skipped} duplicates=${report.duplicates} orphaned=${report.orphaned} undecodable=${report.undecodable} failed=${report.failed}\n`,
          );
          for (const duplicate of report.duplicateGames) {
            process.stdout.write(`  duplicate ${duplicate.uid}/${duplicate.gameId}\n`);
          }
          for (const orphan of report.orphanedGames) {
            process.stdout.write(`  orphaned ${orphan.uid}/${orphan.gameId} (deck missing)\n`);
          }
          for (const failure of report.failures) {
            process.stderr.write(`  failed ${failure.uid}/${failure.gameId ?? "*"}: ${failure.message}\n`);
          }
          if (report.failed > 0) process.exitCode = 1;
        }),
      ),
      Effect.catchAll((error) =>
        Effect.sync(() => {
          process.stderr.write(`${error.message}\n`);
          process.exitCode = 1;
        }),
      ),
    ),
  ),
);

export const trackerSyncCommand = Command.make("tracker-sync").pipe(
  Command.withDescription("Tracker log sync maintenance"),
  Command.withSubcommands([backfillCommand]),
);
