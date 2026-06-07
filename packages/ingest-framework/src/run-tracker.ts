import { Context, Effect, Layer } from "effect";

import type { IngestRun, RunStats, WorkUnit } from "./types.js";
import type { ClaimResult, UnitStatus, UnitTransition } from "./unit-record.js";

import {
  FirestoreIndexMissingError,
  FirestoreNotFoundError,
  FirestorePermissionError,
  RunTrackerError,
  SourceMutexError,
} from "./errors.js";

// --- Service Interface ---

export interface RunTracker {
  /** Atomic claim: pending → processing. Returns claim outcome without throwing. */
  readonly claimUnit: (
    runId: string,
    unitId: string
  ) => Effect.Effect<ClaimResult, TrackerError>;
  readonly completeRun: (
    runId: string,
    stats: RunStats
  ) => Effect.Effect<void, TrackerError>;
  /** Create a run that's immediately completed (zero-unit short circuit) */
  readonly createCompletedRun: (
    source: string,
    meta: { readonly params?: Record<string, unknown>; readonly totalDispatched: 0 }
  ) => Effect.Effect<IngestRun, TrackerError>;
  /** Batch-create unit docs in subcollection (all status: "pending") */
  readonly createUnits: (
    runId: string,
    units: readonly WorkUnit[]
  ) => Effect.Effect<void, TrackerError>;

  // --- Distributed worker extensions ---

  readonly failRun: (
    runId: string,
    errors: readonly string[]
  ) => Effect.Effect<void, TrackerError>;

  /** Check if there's an active (running) run for this source */
  readonly getActiveRun: (
    source: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;

  /** Get the last completed (or completed_with_errors) run for watermark */
  readonly getLastCompletedRun: (
    source: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;

  readonly getLastRun: (
    source: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;

  /** Get a run by ID */
  readonly getRun: (
    runId: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;

  /** Read unit status (for idempotent gate) */
  readonly getUnitStatus: (
    runId: string,
    unitId: string
  ) => Effect.Effect<UnitStatus, TrackerError>;

  /** Mark specific units as failed (enqueue failures) */
  readonly markEnqueueFailures: (
    runId: string,
    unitIds: readonly string[]
  ) => Effect.Effect<void, TrackerError>;

  /** Atomic: mark run as completed/completed_with_errors (double-complete guard) */
  readonly markRunComplete: (
    runId: string,
    watermark?: Record<string, unknown>
  ) => Effect.Effect<void, TrackerError>;

  /** Transition run from "dispatching" to "dispatched" — releases the dispatch mutex */
  readonly markRunDispatched: (
    runId: string
  ) => Effect.Effect<void, TrackerError>;

  /** Store source-specific metadata on the run doc (e.g., discovery ETag, card counts) */
  readonly setRunMetadata: (
    runId: string,
    metadata: Record<string, unknown>
  ) => Effect.Effect<void, TrackerError>;

  /** Set totalDispatched after enqueue (actual success count) */
  readonly setTotalDispatched: (
    runId: string,
    count: number
  ) => Effect.Effect<void, TrackerError>;

  readonly startRun: (
    source: string
  ) => Effect.Effect<IngestRun, TrackerError>;

  /** Atomic: create run IF no active run for this source. Returns SourceMutexError on conflict. */
  readonly startRunAtomic: (
    source: string,
    params?: Record<string, unknown>
  ) => Effect.Effect<IngestRun, SourceMutexError | TrackerError>;

  /** Start a run with trigger params */
  readonly startRunWithParams: (
    source: string,
    params?: Record<string, unknown>
  ) => Effect.Effect<IngestRun, TrackerError>;

  /** Atomic: transition unit + increment aggregate + check completion */
  readonly transitionUnit: (
    runId: string,
    unitId: string,
    result: UnitTransition
  ) => Effect.Effect<{ readonly isComplete: boolean }, TrackerError>;
}

/** Base tracker errors (used by all RunTracker methods) */
export type TrackerError =
  | FirestoreIndexMissingError
  | FirestoreNotFoundError
  | FirestorePermissionError
  | RunTrackerError;

export const RunTracker =
  Context.GenericTag<RunTracker>("@pokedojo/RunTracker");

// --- gRPC error code mapping ---

const classifyFirestoreError = (
  cause: unknown,
  operation: string
): TrackerError => {
  const code = extractGrpcCode(cause);
  const msg = cause instanceof Error ? cause.message : String(cause);

  switch (code) {
    case 5:
      return new FirestoreNotFoundError({
        cause,
        message: `Firestore NOT_FOUND: ${msg}`,
        operation,
      });
    case 7:
      return new FirestorePermissionError({
        cause,
        message: `Firestore PERMISSION_DENIED: ${msg}`,
        operation,
      });
    case 9: {
      const indexUrl = extractIndexUrl(msg);
      return new FirestoreIndexMissingError({
        cause,
        indexUrl,
        message: `Firestore FAILED_PRECONDITION: ${msg}`,
        operation,
      });
    }
    default:
      return new RunTrackerError({
        cause,
        message: `Firestore error in ${operation}: ${msg}`,
        operation,
      });
  }
};

const extractGrpcCode = (err: unknown): null | number => {
  if (err == null || typeof err !== "object") return null;
  if (!("code" in err)) return null;
  const record = Object.assign({}, err);
  const code = record.code;
  return typeof code === "number" ? code : null;
};

const extractIndexUrl = (msg: string): string | undefined => {
  const match = /https:\/\/console\.firebase\.google\.com[^\s]+/.exec(msg);
  return match?.[0];
};

// --- Firestore Implementation ---

const INGEST_RUNS_COLLECTION = "ingest_runs";
const UNITS_SUBCOLLECTION = "units";

/** Minimal Firestore-compatible interface for framework usage */
 
export interface IngestFirestoreClient {
  readonly db: {
    batch(): any; // eslint-disable-line @typescript-eslint/no-explicit-any
    collection(path: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any
    runTransaction(fn: (tx: FirestoreTransaction) => Promise<any>): Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
}

/** Minimal Firestore transaction interface */
interface FirestoreTransaction {
  get(ref: any): Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  set(ref: any, data: Record<string, unknown>): void; // eslint-disable-line @typescript-eslint/no-explicit-any
  update(ref: any, data: Record<string, unknown>): void; // eslint-disable-line @typescript-eslint/no-explicit-any
}

// --- Helpers ---

const toDate = (val: unknown): Date => {
  if (val != null && typeof val === "object" && "toDate" in val) {
    const fn = (val as never as { toDate: () => Date }).toDate; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- Firestore Timestamp has toDate()
    if (typeof fn === "function") return fn.call(val);
  }
  return new Date(String(val));
};

const docToIngestRun = (doc: { data(): Record<string, unknown>; id: string; }): IngestRun => {
  const data = doc.data();

  const startedAt = toDate(data.startedAt);
  const completedAt = data.completedAt != null ? toDate(data.completedAt) : null;

  const errorsRaw = data.errors;
  const errors: readonly string[] = Array.isArray(errorsRaw)
    ? errorsRaw.map(String)
    : [];

  const statusRaw = String(data.status ?? "completed");
  const status: IngestRun["status"] =
    statusRaw === "running" || statusRaw === "failed" || statusRaw === "completed_with_errors" ||
    statusRaw === "dispatching" || statusRaw === "dispatched"
      ? statusRaw
      : "completed";

  return {
    completedAt,
    errors,
    id: doc.id,
    itemsFailed: Number(data.itemsFailed ?? 0),
    itemsProcessed: Number(data.itemsProcessed ?? 0),
    metadata: typeof data.metadata === "object" && data.metadata != null
      ? (data.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed above
      : undefined,
    params: typeof data.params === "object" && data.params != null
      ? (data.params as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed above
      : undefined,
    source: String(data.source),
    startedAt,
    status,
    totalDispatched: data.totalDispatched != null ? Number(data.totalDispatched) : undefined,
    watermark: typeof data.watermark === "object" && data.watermark != null
      ? (data.watermark as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed above
      : undefined,
  } satisfies IngestRun;
};

export const RunTrackerLive = (client: IngestFirestoreClient) =>
  Layer.succeed(
    RunTracker,
    RunTracker.of({
      claimUnit: (runId, unitId) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `claimUnit(${runId}/${unitId})`),
          try: async () => {
            const UNIT_LEASE_TTL_MS = 5 * 60 * 1000; // 5 minutes

            return await client.db.runTransaction(async (tx: FirestoreTransaction) => {
              const unitRef = client.db
                .collection(INGEST_RUNS_COLLECTION)
                .doc(runId)
                .collection(UNITS_SUBCOLLECTION)
                .doc(unitId);

              const unitDoc = await tx.get(unitRef);
              const data = unitDoc.data() ?? {};
              const status = String(data.status ?? "pending");

              if (status === "processing") {
                // Check lease expiry — if updatedAt is older than TTL, reclaim
                const updatedAt = data.updatedAt?.toDate?.() ?? data.updatedAt;
                const age = updatedAt instanceof Date
                  ? Date.now() - updatedAt.getTime()
                  : Infinity; // No timestamp → treat as expired

                if (age <= UNIT_LEASE_TTL_MS) {
                  return { outcome: "already_claimed" } satisfies ClaimResult;
                }

                // Lease expired — reclaim the unit
                tx.update(unitRef, { status: "processing", updatedAt: new Date() });
                return { outcome: "claimed" } satisfies ClaimResult;
              }
              if (status === "succeeded" || status === "failed") {
                return { outcome: "already_terminal" } satisfies ClaimResult;
              }

              // pending → processing
              tx.update(unitRef, { status: "processing", updatedAt: new Date() });
              return { outcome: "claimed" } satisfies ClaimResult;
            });
          },
        }),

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

      createUnits: (runId, units) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `createUnits(${runId})`),
          try: async () => {
            const BATCH_LIMIT = 500;
            const unitsCol = client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .collection(UNITS_SUBCOLLECTION);

            for (let i = 0; i < units.length; i += BATCH_LIMIT) {
              const chunk = units.slice(i, i + BATCH_LIMIT);
              const batch = client.db.batch();
              for (const unit of chunk) {
                const ref = unitsCol.doc(unit.id);
                batch.set(ref, {
                  id: unit.id,
                  status: "pending",
                  updatedAt: new Date(),
                });
              }
              await batch.commit();
            }
          },
        }),

      // --- Distributed worker extensions ---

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
              .where("status", "in", ["dispatching", "dispatched", "running"])
              .limit(1)
              .get();

            if (snapshot.empty) return null;
            return docToIngestRun(snapshot.docs[0]);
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

      getUnitStatus: (runId, unitId) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `getUnitStatus(${runId}/${unitId})`),
          try: async () => {
            const doc = await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .collection(UNITS_SUBCOLLECTION)
              .doc(unitId)
              .get();

            if (!doc.exists) return "pending";
            const data = doc.data();
            const status = String(data?.status ?? "pending");
            if (status === "succeeded" || status === "failed" || status === "processing") return status;
            return "pending";
          },
        }),

      markEnqueueFailures: (runId, unitIds) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `markEnqueueFailures(${runId})`),
          try: async () => {
            const batch = client.db.batch();
            const unitsCol = client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .collection(UNITS_SUBCOLLECTION);

            for (const unitId of unitIds) {
              const ref = unitsCol.doc(unitId);
              batch.update(ref, {
                error: "Failed to enqueue to Cloud Tasks",
                status: "failed",
                updatedAt: new Date(),
              });
            }

            // Also increment failed counter on run (read-modify-write to avoid overwrite)
            const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
            const runDoc = await runRef.get();
            const currentFailed = Number(runDoc.data()?.itemsFailed ?? 0);
            batch.update(runRef, { itemsFailed: currentFailed + unitIds.length });

            await batch.commit();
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

              // Double-complete guard — allow completion from dispatched or running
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

      markRunDispatched: (runId) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `markRunDispatched(${runId})`),
          try: async () => {
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .update({ status: "dispatched", lastActivity: new Date() });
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

      startRunAtomic: (source, params) =>
        Effect.gen(function* () {
          const MUTEX_TTL_MS = 2 * 60 * 1000; // 2 minutes (dispatch phase only)

          const result = yield* Effect.tryPromise({
            catch: (cause) => classifyFirestoreError(cause, `startRunAtomic(${source})`),
            try: async () => {
              // Query for any run in "dispatching" state (the mutex phase)
              const snapshot = await client.db
                .collection(INGEST_RUNS_COLLECTION)
                .where("source", "==", source)
                .where("status", "==", "dispatching")
                .limit(1)
                .get();

              if (!snapshot.empty) {
                const staleDocId = snapshot.docs[0].id;

                // Use a transaction to atomically verify + expire the stale run
                const expireResult = await client.db.runTransaction(async (tx: FirestoreTransaction) => {
                  const staleRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(staleDocId);
                  const staleDoc = await tx.get(staleRef);
                  const staleData = staleDoc.data();

                  // Re-verify it's still dispatching (another process may have completed it)
                  if (staleData?.status !== "dispatching") {
                    return { _tag: "cleared" as const };
                  }

                  const lastActivity = staleData.lastActivity?.toDate?.() ?? staleData.startedAt?.toDate?.() ?? new Date(0);
                  const age = Date.now() - lastActivity.getTime();

                  if (age <= MUTEX_TTL_MS) {
                    return { _tag: "conflict" as const, activeRunId: staleDocId };
                  }

                  // TTL expired — determine correct final status
                  const processed = Number(staleData.itemsProcessed ?? 0);
                  const failed = Number(staleData.itemsFailed ?? 0);
                  const total = Number(staleData.totalDispatched ?? 0);
                  const isActuallyComplete = total > 0 && (processed + failed) >= total;

                  if (isActuallyComplete) {
                    const status = failed > 0 ? "completed_with_errors" : "completed";
                    tx.update(staleRef, { completedAt: new Date(), status });
                  } else {
                    tx.update(staleRef, {
                      completedAt: new Date(),
                      errors: [...(Array.isArray(staleData.errors) ? staleData.errors : []), "Run expired: no activity for 10 minutes"],
                      status: "failed",
                    });
                  }

                  return { _tag: "cleared" as const };
                });

                if (expireResult._tag === "conflict") {
                  return expireResult;
                }
              }

              // No active run (or stale one was cleared) — create new run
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
          return result.run;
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

      transitionUnit: (runId, unitId, result) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `transitionUnit(${runId}/${unitId})`),
          try: async () => {
            return await client.db.runTransaction(async (tx: FirestoreTransaction) => {
              const unitRef = client.db
                .collection(INGEST_RUNS_COLLECTION)
                .doc(runId)
                .collection(UNITS_SUBCOLLECTION)
                .doc(unitId);
              const runRef = client.db
                .collection(INGEST_RUNS_COLLECTION)
                .doc(runId);

              // eslint-disable-next-line no-restricted-syntax -- Firestore transaction requires native Promise, not Effect
              const [unitDoc, runDoc] = await Promise.all([
                tx.get(unitRef),
                tx.get(runRef),
              ]);
              const unitData = unitDoc.data() ?? {};
              const runData = runDoc.data() ?? {};

              // Idempotent gate: only transition from "pending" or "processing"
              if (unitData.status !== "pending" && unitData.status !== "processing") {
                const completed = Number(runData.itemsProcessed ?? 0);
                const failed = Number(runData.itemsFailed ?? 0);
                const total = Number(runData.totalDispatched ?? 0);
                return { isComplete: (completed + failed) >= total && total > 0 };
              }

              // Transition unit
              tx.update(unitRef, {
                error: result.error ?? null,
                rowsWritten: result.rowsWritten ?? null,
                status: result.status,
                updatedAt: new Date(),
              });

              // Increment aggregate counter on run
              const currentCompleted = Number(runData.itemsProcessed ?? 0);
              const currentFailed = Number(runData.itemsFailed ?? 0);
              const total = Number(runData.totalDispatched ?? 0);

              const newCompleted = currentCompleted + (result.status === "succeeded" ? 1 : 0);
              const newFailed = currentFailed + (result.status === "failed" ? 1 : 0);

              const runUpdate: Record<string, unknown> = {
                itemsFailed: newFailed,
                itemsProcessed: newCompleted,
                lastActivity: new Date(),
              };
              if (result.status === "failed" && result.error) {
                const errors = Array.isArray(runData.errors) ? runData.errors : [];
                runUpdate.errors = [...errors, result.error];
              }
              tx.update(runRef, runUpdate);

              const isComplete = (newCompleted + newFailed) >= total && total > 0;
              return { isComplete };
            });
          },
        }),
    })
  );
