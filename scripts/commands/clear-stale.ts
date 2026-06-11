/**
 * `pnpm ops clear-stale` — Fail runs stuck with no activity
 *
 * Finds all runs in non-terminal status (dispatching/dispatched/running)
 * whose lastActivity is older than the TTL threshold, and marks them failed.
 *
 * Usage:
 *   pnpm ops clear-stale              — Clear runs idle >10 minutes
 *   pnpm ops clear-stale --ttl 30     — Clear runs idle >30 minutes
 *   pnpm ops clear-stale --dry-run    — Show what would be cleared
 */
import { Command, Options } from "@effect/cli";
import { Effect } from "effect";

import { RunStore } from "@pokedojo/ingest-framework";
import { RunTrackerLayer } from "../lib/firestore.js";

const DEFAULT_TTL_MINUTES = 10;

const ttlOption = Options.integer("ttl").pipe(
  Options.withDescription("Minutes of inactivity before a run is considered stuck"),
  Options.withDefault(DEFAULT_TTL_MINUTES),
);

const dryRunFlag = Options.boolean("dry-run").pipe(
  Options.withDescription("Show what would be cleared without making changes"),
  Options.withDefault(false),
);

export const clearStaleCommand = Command.make("clear-stale", { dryRun: dryRunFlag, ttl: ttlOption }).pipe(
  Command.withDescription("Fail runs stuck with no activity beyond TTL"),
  Command.withHandler(({ dryRun, ttl }) =>
    Effect.gen(function* () {
      const runStore = yield* RunStore;
      const staleRuns = yield* runStore.findStaleRuns(ttl * 60 * 1000);

      if (staleRuns.length === 0) {
        yield* Effect.log("No stale runs found.");
        return;
      }

      yield* Effect.log(`Found ${staleRuns.length} stale run(s):`);
      for (const run of staleRuns) {
        const age = Math.round((Date.now() - new Date(run.lastActivity ?? run.startedAt).getTime()) / 60000);
        yield* Effect.log(`  ${run.id} (${run.status}, idle ${age}m)`);
      }

      if (dryRun) {
        yield* Effect.log("\n--dry-run: no changes made.");
        return;
      }

      for (const run of staleRuns) {
        yield* runStore.failRun(run.id, [`Run expired: no activity for ${ttl} minutes`]);
        yield* Effect.log(`  ✓ failed: ${run.id}`);
      }

      yield* Effect.log(`\nCleared ${staleRuns.length} stale run(s).`);
    }).pipe(
      Effect.provide(RunTrackerLayer),
      Effect.catchAll((error) =>
        Effect.sync(() => {
          console.error("Failed to clear stale runs:", String(error));
          process.exitCode = 1;
        })
      ),
    )
  ),
);
