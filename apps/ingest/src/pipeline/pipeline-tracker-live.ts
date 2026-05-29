/**
 * PipelineRunTrackerLive — Firestore-backed implementation of PipelineRunTracker.
 *
 * Uses Firestore transactions for atomic state transitions (claim, complete, fail).
 * Unit IDs are deterministic: `{runId}:pass-{passIndex}:{itemId}`
 */
import {
  type IngestFirestoreClient,
  makePipelineUnitId,
  type PipelineRunTracker,
  RunTrackerError,
} from "@pokedojo/ingest-framework";
import { Effect } from "effect";

const INGEST_RUNS_COLLECTION = "ingest_runs";
const UNITS_SUBCOLLECTION = "units";

const classifyError = (cause: unknown, operation: string) =>
  new RunTrackerError({
    cause,
    message: cause instanceof Error ? cause.message : String(cause),
    operation,
  });

/**
 * Create a PipelineRunTracker backed by Firestore.
 */
export const PipelineRunTrackerLive = (
  client: IngestFirestoreClient,
): PipelineRunTracker => ({
  completeUnitAndChain: ({ childUnitId, runId, unitId }) =>
    Effect.tryPromise({
      catch: (cause) => classifyError(cause, "completeUnitAndChain"),
      try: async () => {
        return await client.db.runTransaction(async (tx) => {
          const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
          const unitRef = client.db
            .collection(INGEST_RUNS_COLLECTION)
            .doc(runId)
            .collection(UNITS_SUBCOLLECTION)
            .doc(unitId);

          const runSnap = await tx.get(runRef);
          const unitSnap = await tx.get(unitRef);

          // Idempotent: if unit is already terminal, no-op
          const unitData = unitSnap.data();
          if (unitData.status === "succeeded" || unitData.status === "failed") {
            const runData = runSnap.data();
            const unitsTerminal = Number(runData.unitsTerminal ?? 0);
            const unitsCreated = Number(runData.unitsCreated ?? 0);
            return {
              hasFailures: Number(runData.unitsFailed ?? 0) > 0,
              isRunComplete: unitsTerminal >= unitsCreated,
            };
          }

          // Mark unit succeeded
          tx.update(unitRef, {
            completedAt: new Date(),
            status: "succeeded",
          });

          // Create child unit if not final
          let newUnitsCreated = 0;
          if (childUnitId != null) {
            const childRef = client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .collection(UNITS_SUBCOLLECTION)
              .doc(childUnitId);

            tx.set(childRef, {
              createdAt: new Date(),
              itemId: unitData.itemId,
              passIndex: Number(unitData.passIndex ?? 0) + 1,
              status: "pending",
              unitId: childUnitId,
            });
            newUnitsCreated = 1;
          }

          // Update run counters
          const runData = runSnap.data();
          const unitsTerminal = Number(runData.unitsTerminal ?? 0) + 1;
          const unitsCreated = Number(runData.unitsCreated ?? 0) + newUnitsCreated;
          const unitsFailed = Number(runData.unitsFailed ?? 0);

          tx.update(runRef, {
            unitsCreated,
            unitsTerminal,
          });

          const isRunComplete = unitsTerminal >= unitsCreated;

          if (isRunComplete) {
            tx.update(runRef, {
              completedAt: new Date(),
              status: unitsFailed > 0 ? "completed_with_errors" : "completed",
              unitsCreated,
              unitsTerminal,
            });
          }

          return { hasFailures: unitsFailed > 0, isRunComplete };
        });
      },
    }),

  createPipelineRun: ({ itemIds, pipeline, runId }) =>
    Effect.tryPromise({
      catch: (cause) => classifyError(cause, "createPipelineRun"),
      try: async () => {
        const batch = client.db.batch();
        const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);

        batch.set(runRef, {
          pipeline,
          source: `pipeline:${pipeline}`,
          startedAt: new Date(),
          status: "running",
          unitsCreated: itemIds.length,
          unitsTerminal: 0,
        });

        for (const itemId of itemIds) {
          const unitId = makePipelineUnitId(runId, 0, itemId);
          const unitRef = client.db
            .collection(INGEST_RUNS_COLLECTION)
            .doc(runId)
            .collection(UNITS_SUBCOLLECTION)
            .doc(unitId);

          batch.set(unitRef, {
            createdAt: new Date(),
            itemId,
            passIndex: 0,
            status: "pending",
            unitId,
          });
        }

        await batch.commit();
      },
    }),

  failUnit: ({ error, runId, unitId }) =>
    Effect.tryPromise({
      catch: (cause) => classifyError(cause, "failUnit"),
      try: async () => {
        return await client.db.runTransaction(async (tx) => {
          const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
          const unitRef = client.db
            .collection(INGEST_RUNS_COLLECTION)
            .doc(runId)
            .collection(UNITS_SUBCOLLECTION)
            .doc(unitId);

          const runSnap = await tx.get(runRef);
          const unitSnap = await tx.get(unitRef);

          // Idempotent: if already terminal, return current state
          const unitData = unitSnap.data();
          if (unitData.status === "succeeded" || unitData.status === "failed") {
            const runData = runSnap.data();
            const unitsTerminal = Number(runData.unitsTerminal ?? 0);
            const unitsCreated = Number(runData.unitsCreated ?? 0);
            return {
              hasFailures: true,
              isRunComplete: unitsTerminal >= unitsCreated,
            };
          }

          // Mark unit failed
          tx.update(unitRef, {
            completedAt: new Date(),
            error,
            status: "failed",
          });

          // Update run counters
          const runData = runSnap.data();
          const unitsTerminal = Number(runData.unitsTerminal ?? 0) + 1;
          const unitsCreated = Number(runData.unitsCreated ?? 0);
          const unitsFailed = Number(runData.unitsFailed ?? 0) + 1;

          tx.update(runRef, {
            unitsFailed,
            unitsTerminal,
          });

          const isRunComplete = unitsTerminal >= unitsCreated;

          if (isRunComplete) {
            tx.update(runRef, {
              completedAt: new Date(),
              status: "completed_with_errors",
              unitsFailed,
              unitsTerminal,
            });
          }

          return { hasFailures: true, isRunComplete };
        });
      },
    }),

  findOrphanedUnits: (runId) =>
    Effect.tryPromise({
      catch: (cause) => classifyError(cause, "findOrphanedUnits"),
      try: async () => {
        const snapshot = await client.db
          .collection(INGEST_RUNS_COLLECTION)
          .doc(runId)
          .collection(UNITS_SUBCOLLECTION)
          .where("status", "==", "pending")
          .get();

        return snapshot.docs.map((doc: { data: () => Record<string, unknown>; id: string }) => {
          const data = doc.data();
          return {
            itemId: String(data.itemId),
            passIndex: Number(data.passIndex ?? 0),
            unitId: String(data.unitId ?? doc.id),
          };
        });
      },
    }),
});
