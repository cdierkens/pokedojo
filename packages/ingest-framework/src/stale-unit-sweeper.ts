import { Context, Effect, Layer } from "effect";

import { RunCompletion } from "./run-completion.js";
import {
  classifyFirestoreError,
  type FirestoreTransaction,
  INGEST_RUNS_COLLECTION,
  type IngestFirestoreClient,
  toDate,
  type TrackerError,
  UNITS_SUBCOLLECTION,
} from "./run-tracker-shared.js";

export interface StaleUnitSweeper {
  readonly sweep: () => Effect.Effect<SweepResult, TrackerError>;
}

/** Result of a full sweep across all active runs */
export interface SweepResult {
  readonly runs: readonly SweepRunResult[];
  readonly totalSwept: number;
}

/** Result of sweeping a single run */
export interface SweepRunResult {
  readonly completed: boolean;
  readonly runId: string;
  readonly source: string;
  readonly staleUnitsSwept: number;
}

export const StaleUnitSweeper =
  Context.GenericTag<StaleUnitSweeper>("@pokedojo/StaleUnitSweeper");

/**
 * Units stuck in "processing" longer than this are considered dead
 * (Cloud Tasks max retry window is ~10 min with 3 attempts + 300s max backoff)
 */
const STALE_UNIT_THRESHOLD_MS = 15 * 60 * 1000;

/**
 * Only sweep runs that have been inactive for this long.
 * Prevents sweeping runs that are actively processing units.
 */
const RUN_INACTIVITY_THRESHOLD_MS = 15 * 60 * 1000;

/**
 * Hard cap on a run's total lifetime. Runs older than this are force-completed
 * regardless of activity: every remaining pending/processing unit is swept to
 * "failed" and the run is marked complete, releasing the source mutex so the
 * next scheduled run can start. This bounds Cloud Run cost — a pathological
 * run (e.g. a mutex that never drains) can no longer hold the source for days.
 * Must comfortably exceed the expected drain time of the largest run (the
 * Limitless play decklist source can discover ~10k units; at 20 concurrent
 * that's a few hours), while staying well under the daily cron interval.
 */
const MAX_RUN_DURATION_MS = 6 * 60 * 60 * 1000;

export const StaleUnitSweeperLive = (client: IngestFirestoreClient) =>
  Layer.effect(
    StaleUnitSweeper,
    Effect.gen(function* () {
      const runCompletion = yield* RunCompletion;

      return StaleUnitSweeper.of({
        sweep: () =>
          Effect.gen(function* () {
            const sweepResult = yield* Effect.tryPromise({
              catch: (cause) => classifyFirestoreError(cause, "sweep"),
              try: async () => {
                // 1. Find all active runs
                const activeSnapshot = await client.db
                  .collection(INGEST_RUNS_COLLECTION)
                  .where("status", "in", ["dispatched", "dispatching", "running"])
                  .get();

                const now = Date.now();
                const runs: SweepRunResult[] = [];
                const completedRunIds: string[] = [];
                let totalSwept = 0;
                const BATCH_LIMIT = 500;

                if (activeSnapshot.empty) {
                  // No active runs — skip to failed-run cleanup below
                } else {

                for (const runDoc of activeSnapshot.docs) {
                  const runData = runDoc.data();
                  const source = String(runData.source ?? "unknown");
                  const lastActivity = runData.lastActivity
                    ? toDate(runData.lastActivity)
                    : runData.startedAt
                      ? toDate(runData.startedAt)
                      : new Date(0);
                  const startedAt = runData.startedAt
                    ? toDate(runData.startedAt)
                    : new Date(0);
                  const runAge = now - startedAt.getTime();
                  const overMaxDuration = runAge > MAX_RUN_DURATION_MS;

                  // Skip runs that have recent activity, UNLESS the run has
                  // blown past the max-duration cap. A run over the cap is
                  // force-completed even if it is still actively processing.
                  if (!overMaxDuration && now - lastActivity.getTime() < RUN_INACTIVITY_THRESHOLD_MS) {
                    continue;
                  }

                  // 2. Find units still in play. For over-cap runs we sweep ALL
                  // pending + processing units (queued but never claimed, plus
                  // in-flight). For stale runs we only sweep genuinely stale
                  // processing units.
                  const unitsCol = client.db
                    .collection(INGEST_RUNS_COLLECTION)
                    .doc(runDoc.id)
                    .collection(UNITS_SUBCOLLECTION);

                  let genuinelyStale: { data(): Record<string, unknown>; ref: unknown }[];
                  if (overMaxDuration) {
                    const inFlight = await unitsCol
                      .where("status", "in", ["pending", "processing"])
                      .get();
                    genuinelyStale = inFlight.docs;
                  } else {
                    const staleUnits = await unitsCol
                      .where("status", "==", "processing")
                      .get();

                    // Filter to units that are genuinely stale (past threshold)
                    genuinelyStale = staleUnits.docs.filter((unitDoc: { data(): Record<string, unknown>; ref: unknown }) => {
                      const unitData = unitDoc.data();
                      const updatedAt = unitData.updatedAt
                        ? toDate(unitData.updatedAt)
                        : new Date(0);
                      return now - updatedAt.getTime() >= STALE_UNIT_THRESHOLD_MS;
                    });
                  }

                  if (genuinelyStale.length === 0) {
                    // No stale units — check if run is actually complete already.
                    // Over-cap runs always complete: the goal is to release the
                    // source mutex and bound cost, even if the run was stuck in
                    // dispatching before totalDispatched was recorded.
                    const processed = Number(runData.itemsProcessed ?? 0);
                    const failed = Number(runData.itemsFailed ?? 0);
                    const total = Number(runData.totalDispatched ?? 0);

                    if (overMaxDuration || (total > 0 && (processed + failed) >= total)) {
                      completedRunIds.push(runDoc.id);
                      runs.push({ completed: true, runId: runDoc.id, source, staleUnitsSwept: 0 });
                    }
                    continue;
                  }

                  const sweepReason = overMaxDuration
                    ? `Run exceeded max duration (${Math.round(MAX_RUN_DURATION_MS / 3.6e6)}h) — swept by stale unit sweeper`
                    : "Cloud Tasks retries exhausted — swept by stale unit sweeper";

                  // 3. Batch update stale units to "failed"
                  for (let i = 0; i < genuinelyStale.length; i += BATCH_LIMIT) {
                    const chunk = genuinelyStale.slice(i, i + BATCH_LIMIT);
                    const batch = client.db.batch();
                    for (const unitDoc of chunk) {
                      batch.update(unitDoc.ref, {
                        error: sweepReason,
                        status: "failed",
                        updatedAt: new Date(),
                      });
                    }
                    await batch.commit();
                  }

                  // 4. Atomically update run counters via transaction
                  const staleCount = genuinelyStale.length;
                  const isComplete = await client.db.runTransaction(async (tx: FirestoreTransaction) => {
                    const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runDoc.id);
                    const freshRunDoc = await tx.get(runRef);
                    const freshData = freshRunDoc.data() ?? {};

                    const currentFailed = Number(freshData.itemsFailed ?? 0);
                    const currentProcessed = Number(freshData.itemsProcessed ?? 0);
                    const total = Number(freshData.totalDispatched ?? 0);

                    const newFailed = currentFailed + staleCount;
                    // Over-cap runs must always terminate to release the source
                    // mutex — even if totalDispatched was never recorded (e.g. a
                    // dispatch stuck before setTotalDispatched).
                    const complete = overMaxDuration
                      || (total > 0 && (currentProcessed + newFailed) >= total);

                    const runUpdate: Record<string, unknown> = {
                      itemsFailed: newFailed,
                      lastActivity: new Date(),
                    };

                    if (complete) {
                      const errors = Array.isArray(freshData.errors) ? freshData.errors : [];
                      runUpdate.errors = [
                        ...errors,
                        `${staleCount} units swept as failed (${overMaxDuration ? "run exceeded max duration" : "Cloud Tasks retries exhausted"})`,
                      ];
                    }

                    tx.update(runRef, runUpdate);
                    return complete;
                  });

                  if (isComplete) {
                    completedRunIds.push(runDoc.id);
                  }

                  totalSwept += staleCount;
                  runs.push({
                    completed: isComplete,
                    runId: runDoc.id,
                    source,
                    staleUnitsSwept: staleCount,
                  });
                }
                } // end if (!activeSnapshot.empty)

                // 5. Sweep orphaned units in recently-failed runs
                const ONE_HOUR_MS = 60 * 60 * 1000;
                const failedCutoff = new Date(now - ONE_HOUR_MS);
                const failedSnapshot = await client.db
                  .collection(INGEST_RUNS_COLLECTION)
                  .where("status", "==", "failed")
                  .where("completedAt", ">=", failedCutoff)
                  .get();

                for (const runDoc of failedSnapshot.docs) {
                  const runData = runDoc.data();
                  const source = String(runData.source ?? "unknown");

                  const unitsCol = client.db
                    .collection(INGEST_RUNS_COLLECTION)
                    .doc(runDoc.id)
                    .collection(UNITS_SUBCOLLECTION);

                  const orphanedUnits = await unitsCol
                    .where("status", "==", "processing")
                    .get();

                  if (orphanedUnits.empty) continue;

                  // Batch update orphaned units to "failed"
                  for (let i = 0; i < orphanedUnits.docs.length; i += BATCH_LIMIT) {
                    const chunk = orphanedUnits.docs.slice(i, i + BATCH_LIMIT);
                    const batch = client.db.batch();
                    for (const unitDoc of chunk) {
                      batch.update(unitDoc.ref, {
                        error: "Run failed — orphaned unit cleaned up by sweep",
                        status: "failed",
                        updatedAt: new Date(),
                      });
                    }
                    await batch.commit();
                  }

                  // Update run counters
                  const orphanCount = orphanedUnits.docs.length;
                  await client.db.runTransaction(async (tx: FirestoreTransaction) => {
                    const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runDoc.id);
                    const freshRunDoc = await tx.get(runRef);
                    const freshData = freshRunDoc.data() ?? {};
                    const currentFailed = Number(freshData.itemsFailed ?? 0);
                    tx.update(runRef, { itemsFailed: currentFailed + orphanCount });
                  });

                  totalSwept += orphanCount;
                  runs.push({
                    completed: false,
                    runId: runDoc.id,
                    source,
                    staleUnitsSwept: orphanCount,
                  });
                }

                return { completedRunIds, runs, totalSwept };
              },
            });

            // Complete runs via RunCompletion (handles status guards + consistent completion)
            // Watermark is omitted — swept runs are incomplete by nature.
            // Sources using watermarks will re-discover these units on the next run,
            // but shouldProcess/dedup logic will skip already-succeeded items.
            for (const runId of sweepResult.completedRunIds) {
              yield* runCompletion.markRunComplete(runId);
            }

            return { runs: sweepResult.runs, totalSwept: sweepResult.totalSwept };
          }),
      });
    })
  );
