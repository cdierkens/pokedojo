import { Context, Effect, Layer } from "effect";

import type { WorkUnit } from "./types.js";
import type { ClaimResult, UnitStatus, UnitTransition } from "./unit-record.js";

import {
  classifyFirestoreError,
  type FirestoreTransaction,
  INGEST_RUNS_COLLECTION,
  type IngestFirestoreClient,
  type TrackerError,
  UNITS_SUBCOLLECTION,
} from "./run-tracker-shared.js";

/** Firestore WriteBatch hard limit. */
const FIRESTORE_BATCH_LIMIT = 500;

export interface UnitTracker {
  readonly claimUnit: (
    runId: string,
    unitId: string
  ) => Effect.Effect<ClaimResult, TrackerError>;
  readonly createUnits: (
    runId: string,
    units: readonly WorkUnit[]
  ) => Effect.Effect<void, TrackerError>;
  readonly getUnitStatus: (
    runId: string,
    unitId: string
  ) => Effect.Effect<UnitStatus, TrackerError>;
  readonly markEnqueueFailures: (
    runId: string,
    unitIds: readonly string[]
  ) => Effect.Effect<void, TrackerError>;
  readonly transitionUnit: (
    runId: string,
    unitId: string,
    result: UnitTransition
  ) => Effect.Effect<{ readonly isComplete: boolean }, TrackerError>;
}

export const UnitTracker =
  Context.GenericTag<UnitTracker>("@pokedojo/UnitTracker");

export const UnitTrackerLive = (client: IngestFirestoreClient) =>
  Layer.succeed(
    UnitTracker,
    UnitTracker.of({
      claimUnit: (runId, unitId) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `claimUnit(${runId}/${unitId})`),
          try: async () => {
            const UNIT_LEASE_TTL_MS = 5 * 60 * 1000;
            const TERMINAL_STATUSES = new Set(["completed", "completed_with_errors", "failed"]);

            return await client.db.runTransaction(async (tx: FirestoreTransaction) => {
              // Check parent run status — reject claims on terminal runs
              const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
              const runDoc = await tx.get(runRef);
              const runData = runDoc.data();
              if (!runData || TERMINAL_STATUSES.has(String(runData.status))) {
                return { outcome: "run_terminal" } satisfies ClaimResult;
              }

              const unitRef = client.db
                .collection(INGEST_RUNS_COLLECTION)
                .doc(runId)
                .collection(UNITS_SUBCOLLECTION)
                .doc(unitId);

              const unitDoc = await tx.get(unitRef);
              const data = unitDoc.data() ?? {};
              const status = String(data.status ?? "pending");

              if (status === "processing") {
                const updatedAt = data.updatedAt?.toDate?.() ?? data.updatedAt;
                const age = updatedAt instanceof Date
                  ? Date.now() - updatedAt.getTime()
                  : Infinity;

                if (age <= UNIT_LEASE_TTL_MS) {
                  return { outcome: "already_claimed" } satisfies ClaimResult;
                }

                tx.update(unitRef, { status: "processing", updatedAt: new Date() });
                return { outcome: "claimed" } satisfies ClaimResult;
              }
              if (status === "succeeded" || status === "failed") {
                return { outcome: "already_terminal" } satisfies ClaimResult;
              }

              tx.update(unitRef, { status: "processing", updatedAt: new Date() });
              return { outcome: "claimed" } satisfies ClaimResult;
            });
          },
        }),
      createUnits: (runId, units) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `createUnits(${runId})`),
          try: async () => {
            const unitsCol = client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .collection(UNITS_SUBCOLLECTION);

            for (let i = 0; i < units.length; i += FIRESTORE_BATCH_LIMIT) {
              const chunk = units.slice(i, i + FIRESTORE_BATCH_LIMIT);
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
            const unitsCol = client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .collection(UNITS_SUBCOLLECTION);

            // Firestore batches cap at 500 writes; a failed enqueue can cover thousands of units.
            for (let i = 0; i < unitIds.length; i += FIRESTORE_BATCH_LIMIT) {
              const batch = client.db.batch();
              for (const unitId of unitIds.slice(i, i + FIRESTORE_BATCH_LIMIT)) {
                batch.update(unitsCol.doc(unitId), {
                  error: "Failed to enqueue to Cloud Tasks",
                  status: "failed",
                  updatedAt: new Date(),
                });
              }
              await batch.commit();
            }

            const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
            const runDoc = await runRef.get();
            const currentFailed = Number(runDoc.data()?.itemsFailed ?? 0);
            await runRef.update({ itemsFailed: currentFailed + unitIds.length });
          },
        }),
      transitionUnit: (runId, unitId, result) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `transitionUnit(${runId}/${unitId})`),
          try: async () => {
            const TERMINAL_STATUSES = new Set(["completed", "completed_with_errors", "failed"]);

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

              // Guard: if run is already terminal, mark unit failed and skip counter updates
              if (TERMINAL_STATUSES.has(String(runData.status))) {
                if (unitData.status === "pending" || unitData.status === "processing") {
                  tx.update(unitRef, {
                    error: "Run already terminal — unit abandoned",
                    status: "failed",
                    updatedAt: new Date(),
                  });
                }
                return { isComplete: true };
              }

              if (unitData.status !== "pending" && unitData.status !== "processing") {
                const completed = Number(runData.itemsProcessed ?? 0);
                const failed = Number(runData.itemsFailed ?? 0);
                const total = Number(runData.totalDispatched ?? 0);
                return { isComplete: (completed + failed) >= total && total > 0 };
              }

              tx.update(unitRef, {
                error: result.error ?? null,
                rowsWritten: result.rowsWritten ?? null,
                status: result.status,
                updatedAt: new Date(),
              });

              const currentCompleted = Number(runData.itemsProcessed ?? 0);
              const currentFailed = Number(runData.itemsFailed ?? 0);
              const existingRowsWritten = typeof runData.rowsWritten === "number"
                ? runData.rowsWritten
                : null;
              const total = Number(runData.totalDispatched ?? 0);

              const newCompleted = currentCompleted + (result.status === "succeeded" ? 1 : 0);
              const newFailed = currentFailed + (result.status === "failed" ? 1 : 0);
              const newRowsWritten = (existingRowsWritten ?? 0) +
                (result.status === "succeeded" ? (result.rowsWritten ?? 0) : 0);

              const runUpdate: Record<string, unknown> = {
                itemsFailed: newFailed,
                itemsProcessed: newCompleted,
                lastActivity: new Date(),
              };
              // Preserve the legacy itemsProcessed fallback for pre-rollout runs
              // until a post-rollout unit actually writes rows.
              if (existingRowsWritten !== null || newRowsWritten > 0) {
                runUpdate.rowsWritten = newRowsWritten;
              }
              // NOTE: We deliberately do NOT write succeededIds/errors arrays
              // on the run doc. Appending to an array in a transaction (read →
              // append → write) is O(n²) in bytes per run and blows past
              // Firestore's per-doc size and index-entry limits for large runs.
              // Success/failure state lives on the unit doc; watermark
              // computation reads from the units subcollection.
              tx.update(runRef, runUpdate);

              const isComplete = (newCompleted + newFailed) >= total && total > 0;
              return { isComplete };
            });
          },
        }),
    })
  );
