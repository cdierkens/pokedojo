import { Context, Effect, Layer } from "effect";

import type { IngestRun } from "./types.js";

import {
  classifyFirestoreError,
  docToIngestRun,
  INGEST_RUNS_COLLECTION,
  type IngestFirestoreClient,
  type TrackerError,
} from "./run-tracker-shared.js";

export interface RunStore {
  readonly createCompletedRun: (
    source: string,
    meta: { readonly params?: Record<string, unknown>; readonly totalDispatched: 0 }
  ) => Effect.Effect<IngestRun, TrackerError>;
  readonly getLastCompletedRun: (
    source: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;
  readonly getLastRun: (
    source: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;
  readonly getRun: (
    runId: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;
  readonly markRunDispatched: (
    runId: string
  ) => Effect.Effect<void, TrackerError>;
  readonly setRunMetadata: (
    runId: string,
    metadata: Record<string, unknown>
  ) => Effect.Effect<void, TrackerError>;
  readonly setTotalDispatched: (
    runId: string,
    count: number
  ) => Effect.Effect<void, TrackerError>;
  readonly startRun: (
    source: string
  ) => Effect.Effect<IngestRun, TrackerError>;
  readonly startRunWithParams: (
    source: string,
    params?: Record<string, unknown>
  ) => Effect.Effect<IngestRun, TrackerError>;
}

export const RunStore = Context.GenericTag<RunStore>("@pokedojo/RunStore");

export const RunStoreLive = (client: IngestFirestoreClient) =>
  Layer.succeed(
    RunStore,
    RunStore.of({
      createCompletedRun: (source, meta) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `createCompletedRun(${source})`),
          try: async () => {
            const id = `${source}-${Date.now()}`;
            const run: IngestRun = {
              completedAt: new Date(),
              errors: [],
              id,
              itemsFailed: 0,
              itemsProcessed: 0,
              params: meta.params,
              source,
              startedAt: new Date(),
              status: "completed",
              totalDispatched: 0,
            };
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(id)
              .set({ ...run });
            return run;
          },
        }),
      getLastCompletedRun: (source) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `getLastCompletedRun(${source})`),
          try: async () => {
            const snapshot = await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .where("source", "==", source)
              .where("status", "in", ["completed", "completed_with_errors"])
              .orderBy("startedAt", "desc")
              .limit(1)
              .get();

            if (snapshot.empty) return null;
            return docToIngestRun(snapshot.docs[0]);
          },
        }),
      getLastRun: (source) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `getLastRun(${source})`),
          try: async () => {
            const snapshot = await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .where("source", "==", source)
              .where("status", "==", "completed")
              .orderBy("startedAt", "desc")
              .limit(1)
              .get();

            if (snapshot.empty) return null;
            return docToIngestRun(snapshot.docs[0]);
          },
        }),
      getRun: (runId) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `getRun(${runId})`),
          try: async () => {
            const doc = await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .get();

            if (!doc.exists) return null;
            return docToIngestRun(doc);
          },
        }),
      markRunDispatched: (runId) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `markRunDispatched(${runId})`),
          try: async () => {
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .update({ lastActivity: new Date(), status: "dispatched" });
          },
        }),
      setRunMetadata: (runId, metadata) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `setRunMetadata(${runId})`),
          try: async () => {
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .update({ metadata });
          },
        }),
      setTotalDispatched: (runId, count) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `setTotalDispatched(${runId})`),
          try: async () => {
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .update({ totalDispatched: count });
          },
        }),
      startRun: (source) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `startRun(${source})`),
          try: async () => {
            const id = `${source}-${Date.now()}`;
            const run: IngestRun = {
              completedAt: null,
              errors: [],
              id,
              itemsFailed: 0,
              itemsProcessed: 0,
              source,
              startedAt: new Date(),
              status: "running",
            };
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(id)
              .set({ ...run });
            return run;
          },
        }),
      startRunWithParams: (source, params) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `startRunWithParams(${source})`),
          try: async () => {
            const id = `${source}-${Date.now()}`;
            const run: IngestRun = {
              completedAt: null,
              errors: [],
              id,
              itemsFailed: 0,
              itemsProcessed: 0,
              params,
              source,
              startedAt: new Date(),
              status: "running",
              totalDispatched: 0,
            };
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(id)
              .set({ ...run });
            return run;
          },
        }),
    })
  );
