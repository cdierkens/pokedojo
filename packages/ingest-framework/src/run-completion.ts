import { Context, Effect, Layer } from "effect";

import type { RunStats } from "./types.js";

import {
  classifyFirestoreError,
  type FirestoreTransaction,
  INGEST_RUNS_COLLECTION,
  type IngestFirestoreClient,
  type TrackerError,
} from "./run-tracker-shared.js";
import { reportZeroOutputForSource } from "./zero-output.js";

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
        Effect.gen(function* () {
          const source = yield* Effect.tryPromise({
            catch: (cause) => classifyFirestoreError(cause, `completeRun(${runId})`),
            try: async () => {
              const ref = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
              const runDoc = await ref.get();
              const sourceValue = runDoc.data()?.source;
              await ref.update({
                completedAt: new Date(),
                errors: stats.errors,
                itemsFailed: stats.itemsFailed,
                itemsProcessed: stats.itemsProcessed,
                rowsWritten: stats.rowsWritten,
                status: "completed",
              });
              return typeof sourceValue === "string" ? sourceValue : null;
            },
          });
          if (source) yield* reportZeroOutputForSource(client, source);
        }),
      markRunComplete: (runId, watermark) =>
        Effect.gen(function* () {
          const source = yield* Effect.tryPromise({
            catch: (cause) => classifyFirestoreError(cause, `markRunComplete(${runId})`),
            try: async () => {
              let completedSource: null | string = null;
              await client.db.runTransaction(async (tx: FirestoreTransaction) => {
                const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
                const runDoc = await tx.get(runRef);
                const data = runDoc.data() ?? {};

                const completableStatuses = new Set(["dispatched", "dispatching", "running"]);
                if (!completableStatuses.has(data.status)) {
                  // eslint-disable-next-line no-console -- inside Firestore transaction callback, Effect logging unavailable
                  console.warn(
                    `[markRunComplete] Skipped run ${runId}: status="${data.status}" is not completable`
                  );
                  return;
                }

                const failed = Number(data.itemsFailed ?? 0);
                const status = failed > 0 ? "completed_with_errors" : "completed";

                const update: Record<string, unknown> = {
                  completedAt: new Date(),
                  status,
                };
                if (typeof data.source === "string") completedSource = data.source;
                // Persist watermark. When callers don't provide one (e.g. the
                // stale-unit sweeper), fall back to the discovery metadata that
                // sources populate during discover() — this prevents the "next
                // run rediscovers everything" trap for large sources like
                // tcgdex where re-emitting 20k units is expensive.
                if (watermark) {
                  update.watermark = watermark;
                } else if (data.metadata != null && typeof data.metadata === "object") {
                  // Promote only non-array metadata fields. Discovery metadata
                  // like `discoveredIds` can hold tens of thousands of entries
                  // (e.g. limitless-play-decklists discovers ~10k decklists in a
                  // single run). Re-persisting that array under a new `watermark`
                  // field doubles the document's index entries and blows past
                  // Firestore's 40k index-entry-per-document limit, which fails
                  // the whole completion transaction. Sources read `discoveredIds`
                  // from `metadata`, not `watermark`, so excluding arrays is safe.
                  const promoted: Record<string, unknown> = {};
                  for (const [key, value] of Object.entries(data.metadata)) {
                    if (!Array.isArray(value)) promoted[key] = value;
                  }
                  if (Object.keys(promoted).length > 0) {
                    update.watermark = promoted;
                  }
                }
                tx.update(runRef, update);
              });
              return completedSource;
            },
          });
          if (source) yield* reportZeroOutputForSource(client, source);
        }),
    })
  );
