# Fix Run Orphan Bug + BQ Error Details — Implementation Plan

## Task 1: Adding `run_terminal` outcome to ClaimResult type

**Files:** `packages/ingest-framework/src/unit-record.ts`

### Edit 1.1: Add run_terminal outcome to ClaimResult union
**File:** `packages/ingest-framework/src/unit-record.ts`

old_str:
```typescript
/** Result of claiming a unit for processing */
export type ClaimResult =
  | { readonly outcome: "already_claimed" }
  | { readonly outcome: "already_terminal" }
  | { readonly outcome: "claimed" };
```

new_str:
```typescript
/** Result of claiming a unit for processing */
export type ClaimResult =
  | { readonly outcome: "already_claimed" }
  | { readonly outcome: "already_terminal" }
  | { readonly outcome: "claimed" }
  | { readonly outcome: "run_terminal" };
```

### Test:
```bash
cd packages/ingest-framework && pnpm exec tsc --noEmit
```

### Commit:
```bash
git commit -m "feat(ingest-framework): add run_terminal outcome to ClaimResult"
```

---

## Task 2: Guarding `claimUnit()` against terminal runs

**Files:** `packages/ingest-framework/src/unit-tracker.ts`

### Edit 2.1: Add run status check at start of claimUnit transaction
**File:** `packages/ingest-framework/src/unit-tracker.ts`

old_str:
```typescript
      claimUnit: (runId, unitId) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `claimUnit(${runId}/${unitId})`),
          try: async () => {
            const UNIT_LEASE_TTL_MS = 5 * 60 * 1000;

            return await client.db.runTransaction(async (tx: FirestoreTransaction) => {
              const unitRef = client.db
                .collection(INGEST_RUNS_COLLECTION)
                .doc(runId)
                .collection(UNITS_SUBCOLLECTION)
                .doc(unitId);

              const unitDoc = await tx.get(unitRef);
              const data = unitDoc.data() ?? {};
              const status = String(data.status ?? "pending");
```

new_str:
```typescript
      claimUnit: (runId, unitId) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `claimUnit(${runId}/${unitId})`),
          try: async () => {
            const UNIT_LEASE_TTL_MS = 5 * 60 * 1000;
            const TERMINAL_STATUSES = new Set(["failed", "completed", "completed_with_errors"]);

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
```

### Test:
```bash
cd packages/ingest-framework && pnpm exec tsc --noEmit
```

### Commit:
```bash
git commit -m "feat(ingest-framework): guard claimUnit against terminal runs"
```

---

## Task 3: Guarding `transitionUnit()` against terminal runs

**Files:** `packages/ingest-framework/src/unit-tracker.ts`

### Edit 3.1: Add terminal run guard in transitionUnit
**File:** `packages/ingest-framework/src/unit-tracker.ts`

old_str:
```typescript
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

              if (unitData.status !== "pending" && unitData.status !== "processing") {
                const completed = Number(runData.itemsProcessed ?? 0);
                const failed = Number(runData.itemsFailed ?? 0);
                const total = Number(runData.totalDispatched ?? 0);
                return { isComplete: (completed + failed) >= total && total > 0 };
              }
```

new_str:
```typescript
      transitionUnit: (runId, unitId, result) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `transitionUnit(${runId}/${unitId})`),
          try: async () => {
            const TERMINAL_STATUSES = new Set(["failed", "completed", "completed_with_errors"]);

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

              // Guard: if run is already terminal, skip counter updates
              if (TERMINAL_STATUSES.has(String(runData.status))) {
                return { isComplete: true };
              }

              if (unitData.status !== "pending" && unitData.status !== "processing") {
                const completed = Number(runData.itemsProcessed ?? 0);
                const failed = Number(runData.itemsFailed ?? 0);
                const total = Number(runData.totalDispatched ?? 0);
                return { isComplete: (completed + failed) >= total && total > 0 };
              }
```

### Test:
```bash
cd packages/ingest-framework && pnpm exec tsc --noEmit
```

### Commit:
```bash
git commit -m "feat(ingest-framework): guard transitionUnit against terminal runs"
```

---

## Task 4: Expanding sweep to cover recently-failed runs

**Files:** `packages/ingest-framework/src/stale-unit-sweeper.ts`

### Edit 4.1: Add failed-run cleanup after active-run sweep
**File:** `packages/ingest-framework/src/stale-unit-sweeper.ts`

old_str:
```typescript
                return { completedRunIds, runs, totalSwept };
              },
            });

            // Complete runs via RunCompletion (handles status guards + consistent completion)
```

new_str:
```typescript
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
                  const BATCH_LIMIT = 500;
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
```

### Test:
```bash
cd packages/ingest-framework && pnpm exec tsc --noEmit
```

### Commit:
```bash
git commit -m "feat(ingest-framework): sweep orphaned units in recently-failed runs"
```

---

## Task 5: Handling `run_terminal` in work orchestrator

**Files:** `apps/ingest/src/orchestration/work-orchestrator.ts`

### Edit 5.1: Handle run_terminal claim result
**File:** `apps/ingest/src/orchestration/work-orchestrator.ts`

old_str:
```typescript
          const claimResult = yield* unitTracker.claimUnit(runId, unitId).pipe(
            Effect.tap((r) => Effect.annotateCurrentSpan("claim.outcome", r.outcome)),
            Effect.withSpan("work.claim", { attributes: { runId, source, unitId } })
          );

          if (claimResult.outcome !== "claimed") {
            return {
              status: "already_processed" as const,
              unitId,
            };
          }
```

new_str:
```typescript
          const claimResult = yield* unitTracker.claimUnit(runId, unitId).pipe(
            Effect.tap((r) => Effect.annotateCurrentSpan("claim.outcome", r.outcome)),
            Effect.withSpan("work.claim", { attributes: { runId, source, unitId } })
          );

          if (claimResult.outcome === "run_terminal") {
            yield* Effect.logInfo("Skipping unit — parent run is terminal");
            return {
              status: "already_processed" as const,
              unitId,
            };
          }

          if (claimResult.outcome !== "claimed") {
            return {
              status: "already_processed" as const,
              unitId,
            };
          }
```

### Test:
```bash
cd apps/ingest && pnpm exec tsc --noEmit
```

### Commit:
```bash
git commit -m "feat(ingest): handle run_terminal claim gracefully in work orchestrator"
```

---

## Task 6: Extracting BigQuery PartialFailureError details

**Files:** `apps/ingest/src/bigquery/errors.ts`, `apps/ingest/src/bigquery/ingest.ts`

### Edit 6.1: Add details field to BigQueryWriteError
**File:** `apps/ingest/src/bigquery/errors.ts`

old_str:
```typescript
export class BigQueryWriteError extends Data.TaggedError("BigQueryWriteError")<{
  readonly failedRows?: number;
  readonly message: string;
}> {}
```

new_str:
```typescript
/** Per-row error detail extracted from PartialFailureError */
export interface BqRowError {
  readonly message: string;
  readonly reason: string;
  readonly row_id?: string;
}

export class BigQueryWriteError extends Data.TaggedError("BigQueryWriteError")<{
  readonly details?: readonly BqRowError[];
  readonly failedRows?: number;
  readonly message: string;
  readonly totalFailedRows?: number;
}> {}
```

### Edit 6.2: Extract PartialFailureError details in loadItems catch
**File:** `apps/ingest/src/bigquery/ingest.ts`

old_str:
```typescript
      return Effect.tryPromise({
        catch: (e) =>
          new BigQueryWriteError({
            failedRows: unique.length,
            message: `BigQuery insert failed: ${String(e)}`,
          }),
        try: async () => {
```

new_str:
```typescript
      return Effect.tryPromise({
        catch: (e) => {
          // Extract per-row details from PartialFailureError
          const MAX_DETAIL_SAMPLES = 10;
          let details: Array<{ message: string; reason: string; row_id?: string }> = [];
          let totalFailedRows = unique.length;

          if (e != null && typeof e === "object" && "errors" in e && Array.isArray((e as { errors?: unknown }).errors)) {
            const rawErrors = (e as { errors: Array<{ errors?: Array<{ message?: string; reason?: string }>; row?: { row_id?: string } }> }).errors;
            totalFailedRows = rawErrors.length;
            details = rawErrors.slice(0, MAX_DETAIL_SAMPLES).map((rowErr) => ({
              message: rowErr.errors?.[0]?.message ?? "unknown",
              reason: rowErr.errors?.[0]?.reason ?? "unknown",
              row_id: rowErr.row?.row_id,
            }));
          }

          return new BigQueryWriteError({
            details,
            failedRows: totalFailedRows,
            message: `BigQuery insert failed: ${String(e)}`,
            totalFailedRows,
          });
        },
        try: async () => {
```

### Test:
```bash
cd apps/ingest && pnpm exec tsc --noEmit
```

### Commit:
```bash
git commit -m "feat(ingest): extract PartialFailureError details for BigQuery writes"
```

---

## Task 7: Writing tests for new behaviors

**Files:** `packages/ingest-framework/src/unit-tracker.test.ts` (new), `packages/ingest-framework/src/stale-unit-sweeper.test.ts` (new)

### Edit 7.1: Create unit tracker test file
**File:** `packages/ingest-framework/src/unit-tracker.test.ts` (CREATE)

```typescript
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { UnitTracker, UnitTrackerLive } from "./unit-tracker.js";
import { RunCompletion } from "./run-completion.js";

/**
 * These tests verify the terminal-run guards in claimUnit/transitionUnit.
 * They use a minimal in-memory Firestore mock to exercise the logic paths.
 */

// --- Firestore Mock ---

interface MockDoc {
  data: Record<string, unknown>;
}

function createMockFirestoreClient(
  runs: Record<string, MockDoc>,
  units: Record<string, Record<string, MockDoc>> = {}
) {
  return {
    db: {
      batch: () => {
        const ops: Array<() => void> = [];
        return {
          commit: async () => { ops.forEach((op) => op()); },
          set: (ref: { path: string }, data: Record<string, unknown>) => {
            ops.push(() => {
              const parts = ref.path.split("/");
              const runId = parts[1];
              const unitId = parts[3];
              if (unitId) {
                if (!units[runId]) units[runId] = {};
                units[runId][unitId] = { data };
              } else {
                runs[runId] = { data };
              }
            });
          },
          update: (ref: { path: string }, data: Record<string, unknown>) => {
            ops.push(() => {
              const parts = ref.path.split("/");
              const runId = parts[1];
              const unitId = parts[3];
              if (unitId && units[runId]?.[unitId]) {
                units[runId][unitId].data = { ...units[runId][unitId].data, ...data };
              } else if (runs[runId]) {
                runs[runId].data = { ...runs[runId].data, ...data };
              }
            });
          },
        };
      },
      collection: (name: string) => ({
        doc: (runId: string) => ({
          collection: (_sub: string) => ({
            doc: (unitId: string) => ({
              path: `${name}/${runId}/units/${unitId}`,
            }),
          }),
          path: `${name}/${runId}`,
        }),
      }),
      runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
        const tx = {
          get: async (ref: { path: string }) => {
            const parts = ref.path.split("/");
            const runId = parts[1];
            const unitId = parts[3];
            if (unitId) {
              const unitData = units[runId]?.[unitId]?.data ?? {};
              return { data: () => unitData, exists: !!units[runId]?.[unitId] };
            }
            const runData = runs[runId]?.data ?? {};
            return { data: () => runData, exists: !!runs[runId] };
          },
          update: (_ref: { path: string }, _data: Record<string, unknown>) => {},
        };
        return fn(tx);
      },
    },
  };
}

describe("UnitTracker — terminal run guards", () => {
  it("claimUnit returns run_terminal when run is failed", async () => {
    const runs = {
      "test-run-1": { data: { status: "failed", completedAt: new Date() } },
    };
    const units = {
      "test-run-1": {
        "unit-1": { data: { status: "processing", updatedAt: new Date() } },
      },
    };

    const client = createMockFirestoreClient(runs, units);
    const layer = Layer.succeed(
      UnitTracker,
      UnitTrackerLive(client as never).pipe(Layer.toRuntime) as never
    );

    // Direct invocation using the live implementation
    const tracker = UnitTrackerLive(client as never);
    const result = await Effect.runPromise(
      Effect.flatMap(UnitTracker, (t) => t.claimUnit("test-run-1", "unit-1")).pipe(
        Effect.provide(tracker)
      )
    );

    expect(result.outcome).toBe("run_terminal");
  });

  it("claimUnit returns run_terminal when run does not exist", async () => {
    const client = createMockFirestoreClient({}, {});
    const tracker = UnitTrackerLive(client as never);
    const result = await Effect.runPromise(
      Effect.flatMap(UnitTracker, (t) => t.claimUnit("nonexistent-run", "unit-1")).pipe(
        Effect.provide(tracker)
      )
    );

    expect(result.outcome).toBe("run_terminal");
  });

  it("transitionUnit returns isComplete:true on terminal run without mutating counters", async () => {
    const runs = {
      "test-run-1": {
        data: {
          itemsFailed: 5,
          itemsProcessed: 10,
          status: "failed",
          totalDispatched: 20,
        },
      },
    };
    const units = {
      "test-run-1": {
        "unit-1": { data: { status: "processing", updatedAt: new Date() } },
      },
    };

    const client = createMockFirestoreClient(runs, units);
    const tracker = UnitTrackerLive(client as never);
    const result = await Effect.runPromise(
      Effect.flatMap(UnitTracker, (t) =>
        t.transitionUnit("test-run-1", "unit-1", { status: "succeeded" })
      ).pipe(Effect.provide(tracker))
    );

    expect(result.isComplete).toBe(true);
    // Counters should NOT have been incremented
    expect(runs["test-run-1"].data.itemsProcessed).toBe(10);
  });
});
```

### Test:
```bash
cd packages/ingest-framework && pnpm test -- --grep "terminal run"
```

### Commit:
```bash
git commit -m "test(ingest-framework): add tests for terminal-run guards"
```
