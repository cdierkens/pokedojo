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

                if (activeSnapshot.empty) {
                  const emptyRuns: SweepRunResult[] = [];
                  const emptyIds: string[] = [];
                  return { completedRunIds: emptyIds, runs: emptyRuns, totalSwept: 0 };
                }

                const now = Date.now();
                const runs: SweepRunResult[] = [];
                const completedRunIds: string[] = [];
                let totalSwept = 0;

                for (const runDoc of activeSnapshot.docs) {
                  const runData = runDoc.data();
                  const source = String(runData.source ?? "unknown");
                  const lastActivity = runData.lastActivity
                    ? toDate(runData.lastActivity)
                    : runData.startedAt
                      ? toDate(runData.startedAt)
                      : new Date(0);

                  // Skip runs that have recent activity
                  if (now - lastActivity.getTime() < RUN_INACTIVITY_THRESHOLD_MS) {
                    continue;
                  }

                  // 2. Find stale processing units
                  const unitsCol = client.db
                    .collection(INGEST_RUNS_COLLECTION)
                    .doc(runDoc.id)
                    .collection(UNITS_SUBCOLLECTION);

                  const staleUnits = await unitsCol
                    .where("status", "==", "processing")
                    .get();

                  if (staleUnits.empty) {
                    // No stale units — check if run is actually complete already
                    const processed = Number(runData.itemsProcessed ?? 0);
                    const failed = Number(runData.itemsFailed ?? 0);
                    const total = Number(runData.totalDispatched ?? 0);

                    if (total > 0 && (processed + failed) >= total) {
                      completedRunIds.push(runDoc.id);
                      runs.push({ completed: true, runId: runDoc.id, source, staleUnitsSwept: 0 });
                    }
                    continue;
                  }

                  // Filter to units that are genuinely stale (past threshold)
                  const genuinelyStale = staleUnits.docs.filter((unitDoc: { data(): Record<string, unknown>; ref: unknown }) => {
                    const unitData = unitDoc.data();
                    const updatedAt = unitData.updatedAt
                      ? toDate(unitData.updatedAt)
                      : new Date(0);
                    return now - updatedAt.getTime() >= STALE_UNIT_THRESHOLD_MS;
                  });

                  if (genuinelyStale.length === 0) continue;

                  // 3. Batch update stale units to "failed"
                  const BATCH_LIMIT = 500;
                  for (let i = 0; i < genuinelyStale.length; i += BATCH_LIMIT) {
                    const chunk = genuinelyStale.slice(i, i + BATCH_LIMIT);
                    const batch = client.db.batch();
                    for (const unitDoc of chunk) {
                      batch.update(unitDoc.ref, {
                        error: "Cloud Tasks retries exhausted — swept by stale unit sweeper",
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
                    const complete = total > 0 && (currentProcessed + newFailed) >= total;

                    const runUpdate: Record<string, unknown> = {
                      itemsFailed: newFailed,
                      lastActivity: new Date(),
                    };

                    if (complete) {
                      const errors = Array.isArray(freshData.errors) ? freshData.errors : [];
                      runUpdate.errors = [
                        ...errors,
                        `${staleCount} units swept as failed (Cloud Tasks retries exhausted)`,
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
