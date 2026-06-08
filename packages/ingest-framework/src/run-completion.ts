import { Context, Effect, Layer } from "effect";

import type { RunStats } from "./types.js";

import {
  classifyFirestoreError,
  type FirestoreTransaction,
  INGEST_RUNS_COLLECTION,
  type IngestFirestoreClient,
  type TrackerError,
} from "./run-tracker-shared.js";

export interface RunCompletion {
  readonly completeRun: (
    runId: string,
    stats: RunStats
  ) => Effect.Effect<void, TrackerError>;
  readonly markRunComplete: (
    runId: string,
    watermark?: Record<string, unknown>
  ) => Effect.Effect<void, TrackerError>;
}

export const RunCompletion =
  Context.GenericTag<RunCompletion>("@pokedojo/RunCompletion");

export const RunCompletionLive = (client: IngestFirestoreClient) =>
  Layer.succeed(
    RunCompletion,
    RunCompletion.of({
      completeRun: (runId, stats) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `completeRun(${runId})`),
          try: async () => {
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .update({
                completedAt: new Date(),
                errors: stats.errors,
                itemsFailed: stats.itemsFailed,
                itemsProcessed: stats.itemsProcessed,
                status: "completed",
              });
          },
        }),
      markRunComplete: (runId, watermark) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `markRunComplete(${runId})`),
          try: async () => {
            await client.db.runTransaction(async (tx: FirestoreTransaction) => {
              const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
              const runDoc = await tx.get(runRef);
              const data = runDoc.data() ?? {};

              if (data.status !== "running" && data.status !== "dispatched") return;

              const failed = Number(data.itemsFailed ?? 0);
              const status = failed > 0 ? "completed_with_errors" : "completed";

              const update: Record<string, unknown> = {
                completedAt: new Date(),
                status,
              };
              if (watermark) {
                update.watermark = watermark;
              }
              tx.update(runRef, update);
            });
          },
        }),
    })
  );
