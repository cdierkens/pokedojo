import { Context, Effect, Layer } from "effect";

import type { IngestRun } from "./types.js";

import {
  classifyFirestoreError,
  docToIngestRun,
  INGEST_RUNS_COLLECTION,
  type IngestFirestoreClient,
  type TrackerError,
  UNITS_SUBCOLLECTION,
} from "./run-tracker-shared.js";

export interface RunStore {
  readonly createCompletedRun: (
    source: string,
    meta: { readonly params?: Record<string, unknown>; readonly totalDispatched: 0 }
  ) => Effect.Effect<IngestRun, TrackerError>;
  readonly failRun: (
    runId: string,
    errors: readonly string[]
  ) => Effect.Effect<void, TrackerError>;
  readonly findStaleRuns: (
    ttlMs: number
  ) => Effect.Effect<readonly IngestRun[], TrackerError>;
  readonly getLastCompletedRun: (
    source: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;
  /**
   * Most recent completed run for a source that persisted a watermark.
   * Skips completed runs whose completion omitted a watermark (for example a
   * stale-unit sweep) so watermark accumulation does not reset. Optionally
   * excludes a specific run id, such as the current run.
   */
  readonly getLastCompletedRunWithWatermark: (
    source: string,
    excludeRunId?: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;
  readonly getLastRun: (
    source: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;
  /**
   * Most recent run for a source, regardless of status (includes `failed`).
   * Unlike `getLastCompletedRun` this surfaces failures so health checks and
   * alerts can see them. Fetches by source and sorts client-side to avoid a
   * composite index on (source, startedAt).
   */
  readonly getLatestRun: (
    source: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;
  readonly getRun: (
    runId: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;
  /**
   * List the IDs of units in this run whose status is "succeeded".
   * Used by watermark computation. Reads from the units subcollection
   * rather than a growing array on the run doc to avoid quadratic write
   * amplification and per-doc index-entry blowup.
   */
  readonly listSucceededUnitIds: (
    runId: string
  ) => Effect.Effect<readonly string[], TrackerError>;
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
      failRun: (runId, errors) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `failRun(${runId})`),
          try: async () => {
            await client.db.runTransaction(async (tx) => {
              const ref = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
              const doc = await tx.get(ref);
              const data = doc.data();
              // Guard: only fail if still in a non-terminal status
              if (!data || !["dispatched", "dispatching", "running"].includes(data.status)) {
                return;
              }
              tx.update(ref, {
                completedAt: new Date(),
                errors: [...(Array.isArray(data.errors) ? data.errors : []), ...errors],
                status: "failed",
              });
            });
          },
        }),
      findStaleRuns: (ttlMs) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, "findStaleRuns"),
          try: async () => {
            const snapshot = await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .where("status", "in", ["dispatched", "dispatching", "running"])
              .get();

            const now = Date.now();
            // Match SourceMutex TTL behavior: 2 min for dispatching, provided ttlMs for active runs
            const DISPATCH_TTL_MS = 2 * 60 * 1000;
            const runs = snapshot.docs.map(docToIngestRun);
            return runs.filter((run: IngestRun) => {
              const activity = run.lastActivity
                ? new Date(run.lastActivity).getTime()
                : new Date(run.startedAt).getTime();
              const age = now - activity;
              const threshold = run.status === "dispatching" ? DISPATCH_TTL_MS : ttlMs;
              return age > threshold;
            });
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
      getLastCompletedRunWithWatermark: (source, excludeRunId) =>
        Effect.tryPromise({
          catch: (cause) =>
            classifyFirestoreError(cause, `getLastCompletedRunWithWatermark(${source})`),
          try: async (): Promise<IngestRun | null> => {
            const PAGE_SIZE = 20;
            let cursor: unknown = null;

            for (;;) {
              let query = client.db
                .collection(INGEST_RUNS_COLLECTION)
                .where("source", "==", source)
                .where("status", "in", ["completed", "completed_with_errors"])
                .orderBy("startedAt", "desc")
                .limit(PAGE_SIZE);
              if (cursor != null) {
                query = query.startAfter(cursor);
              }

              const snapshot = await query.get();
              const docs: readonly { data(): Record<string, unknown>; id: string }[] =
                snapshot.docs;
              for (const doc of docs) {
                if (doc.id === excludeRunId) continue;
                const run = docToIngestRun(doc);
                if (run.watermark !== undefined) return run;
              }
              if (snapshot.docs.length < PAGE_SIZE) return null;
              cursor = snapshot.docs[snapshot.docs.length - 1];
            }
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
      getLatestRun: (source) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `getLatestRun(${source})`),
          try: async () => {
            const snapshot = await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .where("source", "==", source)
              .get();

            if (snapshot.empty) return null;
            const runs = snapshot.docs.map(docToIngestRun);
            runs.sort((a: IngestRun, b: IngestRun) => b.startedAt.getTime() - a.startedAt.getTime());
            return runs[0] ?? null;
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
      listSucceededUnitIds: (runId) =>
        Effect.tryPromise({
          catch: (cause) =>
            classifyFirestoreError(cause, `listSucceededUnitIds(${runId})`),
          try: async () => {
            const snapshot = await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .collection(UNITS_SUBCOLLECTION)
              .where("status", "==", "succeeded")
              .select()
              .get();

            return snapshot.docs.map((doc: { id: string }) => doc.id);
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
