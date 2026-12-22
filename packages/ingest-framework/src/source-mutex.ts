import { Context, Effect, Layer } from "effect";

import type { IngestRun } from "./types.js";

import { SourceMutexError } from "./errors.js";
import {
  classifyFirestoreError,
  docToIngestRun,
  type FirestoreTransaction,
  INGEST_RUNS_COLLECTION,
  type IngestFirestoreClient,
  type TrackerError,
} from "./run-tracker-shared.js";
import { reportZeroOutputForSource } from "./zero-output.js";

export interface SourceMutex {
  readonly failRun: (
    runId: string,
    errors: readonly string[]
  ) => Effect.Effect<void, TrackerError>;
  readonly getActiveRun: (
    source: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;
  readonly startRunAtomic: (
    source: string,
    params?: Record<string, unknown>
  ) => Effect.Effect<IngestRun, SourceMutexError | TrackerError>;
}

export const SourceMutex =
  Context.GenericTag<SourceMutex>("@pokedojo/SourceMutex");

export const SourceMutexLive = (client: IngestFirestoreClient) =>
  Layer.succeed(
    SourceMutex,
    SourceMutex.of({
      failRun: (runId, errors) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `failRun(${runId})`),
          try: async () => {
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .update({
                completedAt: new Date(),
                errors: [...errors],
                status: "failed",
              });
          },
        }),
      getActiveRun: (source) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `getActiveRun(${source})`),
          try: async () => {
            const snapshot = await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .where("source", "==", source)
              .where("status", "in", ["dispatched", "dispatching", "running"])
              .limit(1)
              .get();

            if (snapshot.empty) return null;
            return docToIngestRun(snapshot.docs[0]);
          },
        }),
      startRunAtomic: (source, params) =>
        Effect.gen(function* () {
          // Dispatch phase: 2 min TTL (short — just discovering units)
          const DISPATCH_TTL_MS = 2 * 60 * 1000;
          // Active run phase: 10 min TTL (no unit has completed in this window)
          const ACTIVE_RUN_TTL_MS = 10 * 60 * 1000;

          let completedSource: null | string = null;
          const result = yield* Effect.tryPromise({
            catch: (cause) => classifyFirestoreError(cause, `startRunAtomic(${source})`),
            try: async () => {
              // Check for ANY active run (dispatching, dispatched, or running)
              const snapshot = await client.db
                .collection(INGEST_RUNS_COLLECTION)
                .where("source", "==", source)
                .where("status", "in", ["dispatched", "dispatching", "running"])
                .limit(1)
                .get();

              if (!snapshot.empty) {
                const staleDocId = snapshot.docs[0].id;

                const expireResult = await client.db.runTransaction(async (tx: FirestoreTransaction) => {
                  const staleRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(staleDocId);
                  const staleDoc = await tx.get(staleRef);
                  const staleData = staleDoc.data();

                  if (!staleData || !["dispatched", "dispatching", "running"].includes(staleData.status)) {
                    return { _tag: "cleared" as const };
                  }

                  const lastActivity = staleData.lastActivity?.toDate?.() ?? staleData.startedAt?.toDate?.() ?? new Date(0);
                  const age = Date.now() - lastActivity.getTime();

                  // Use shorter TTL for dispatch phase, longer for active runs
                  const ttl = staleData.status === "dispatching" ? DISPATCH_TTL_MS : ACTIVE_RUN_TTL_MS;
                  if (age <= ttl) {
                    return { _tag: "conflict" as const, activeRunId: staleDocId };
                  }

                  const processed = Number(staleData.itemsProcessed ?? 0);
                  const failed = Number(staleData.itemsFailed ?? 0);
                  const total = Number(staleData.totalDispatched ?? 0);
                  const isActuallyComplete = total > 0 && (processed + failed) >= total;

                  if (isActuallyComplete) {
                    const status = failed > 0 ? "completed_with_errors" : "completed";
                    tx.update(staleRef, { completedAt: new Date(), status });
                    completedSource = typeof staleData.source === "string" ? staleData.source : source;
                  } else {
                    tx.update(staleRef, {
                      completedAt: new Date(),
                      errors: [...(Array.isArray(staleData.errors) ? staleData.errors : []), `Run expired: no activity for ${ttl / 60000} minutes`],
                      status: "failed",
                    });
                  }

                  return { _tag: "cleared" as const };
                });

                if (expireResult._tag === "conflict") {
                  return expireResult;
                }
              }

              const now = new Date();
              const id = `${source}-${Date.now()}`;
              const run: IngestRun = {
                completedAt: null,
                errors: [],
                id,
                itemsFailed: 0,
                itemsProcessed: 0,
                lastActivity: now,
                params,
                rowsWritten: 0,
                source,
                startedAt: now,
                status: "dispatching",
                totalDispatched: 0,
              };
              await client.db
                .collection(INGEST_RUNS_COLLECTION)
                .doc(id)
                .set({ ...run });
              return { _tag: "created" as const, run };
            },
          });

          if (result._tag === "conflict") {
            return yield* Effect.fail(
              new SourceMutexError({
                activeRunId: result.activeRunId,
                message: `Source "${source}" already has an active run: ${result.activeRunId}`,
                source,
              })
            );
          }
          if (completedSource) {
            yield* reportZeroOutputForSource(client, completedSource);
          }
          return result.run;
        }),
    })
  );
