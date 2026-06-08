# Fix markRunComplete Race Condition — Implementation Plan

## Spec Reference
When all work units complete while dispatch is still running (status = "dispatching"),
`markRunComplete` silently returns because its guard only accepts "running" and "dispatched".
The dispatch catch-up path then calls `markRunComplete` without a watermark. Result: run
completes with no watermark → next discover re-processes everything.

Two bugs:
- Bug A: Guard too narrow in `run-completion.ts`
- Bug B: Missing watermark computation in `dispatch-orchestrator.ts` catch-up path

---

## Task 1: Widening markRunComplete guard to accept "dispatching" status

**Files:** `packages/ingest-framework/src/run-completion.ts`

### Edit 1.1: Accept "dispatching" status and warn on truly unexpected statuses

**File:** `packages/ingest-framework/src/run-completion.ts`

old_str:
```
      markRunComplete: (runId, watermark) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `markRunComplete(${runId})`),
          try: async () => {
            await client.db.runTransaction(async (tx: FirestoreTransaction) => {
              const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
              const runDoc = await tx.get(runRef);
              const data = runDoc.data() ?? {};

              if (data.status !== "running" && data.status !== "dispatched") return;
```

new_str:
```
      markRunComplete: (runId, watermark) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `markRunComplete(${runId})`),
          try: async () => {
            await client.db.runTransaction(async (tx: FirestoreTransaction) => {
              const runRef = client.db.collection(INGEST_RUNS_COLLECTION).doc(runId);
              const runDoc = await tx.get(runRef);
              const data = runDoc.data() ?? {};

              const completableStatuses = new Set(["dispatching", "dispatched", "running"]);
              if (!completableStatuses.has(data.status)) {
                console.warn(
                  `[markRunComplete] Skipped run ${runId}: status="${data.status}" is not completable`
                );
                return;
              }
```

### Test: verify typecheck passes
```bash
pnpm --filter @pokedojo/ingest-framework typecheck
```

### Commit
```bash
git commit -m "fix(ingest-framework): widen markRunComplete guard to accept dispatching status"
```

---

## Task 2: Exporting computeWatermarkForRun from work-orchestrator

**Files:** `apps/ingest/src/orchestration/work-orchestrator.ts`

### Edit 2.1: Add export keyword to computeWatermarkForRun

**File:** `apps/ingest/src/orchestration/work-orchestrator.ts`

old_str:
```
function computeWatermarkForRun(
```

new_str:
```
export function computeWatermarkForRun(
```

### Test: verify typecheck passes
```bash
pnpm --filter @pokedojo/ingest typecheck
```

### Commit
```bash
git commit -m "refactor(ingest): export computeWatermarkForRun for reuse"
```

---

## Task 3: Computing watermark in dispatch catch-up path

**Files:** `apps/ingest/src/orchestration/dispatch-orchestrator.ts`

### Edit 3.1: Import computeWatermarkForRun

**File:** `apps/ingest/src/orchestration/dispatch-orchestrator.ts`

old_str:
```
import { Dispatcher, type DispatchResult as DispatcherResult } from "../services/dispatcher.js";
import { SourceRegistry } from "../sources/registry.js";
```

new_str:
```
import { Dispatcher, type DispatchResult as DispatcherResult } from "../services/dispatcher.js";
import { SourceRegistry } from "../sources/registry.js";
import { computeWatermarkForRun } from "./work-orchestrator.js";
```

### Edit 3.2: Compute watermark in "all dispatched failed" path (line 176)

**File:** `apps/ingest/src/orchestration/dispatch-orchestrator.ts`

old_str:
```
    if (result.dispatched === 0 && result.failed > 0) {
      yield* runCompletion.markRunComplete(runId);
    } else {
```

new_str:
```
    if (result.dispatched === 0 && result.failed > 0) {
      const watermark = yield* computeWatermarkForRun(sourceImpl, runId, runStore);
      yield* runCompletion.markRunComplete(runId, watermark);
    } else {
```

### Edit 3.3: Compute watermark in catch-up path (lines 178-185)

**File:** `apps/ingest/src/orchestration/dispatch-orchestrator.ts`

old_str:
```
      const currentRun = yield* sourceMutex.getActiveRun(source);
      if (currentRun?.id === runId) {
        const total = result.dispatched;
        const done = currentRun.itemsProcessed + currentRun.itemsFailed;
        if (total > 0 && done >= total) {
          yield* runCompletion.markRunComplete(runId);
        }
      }
```

new_str:
```
      const currentRun = yield* sourceMutex.getActiveRun(source);
      if (currentRun?.id === runId) {
        const total = result.dispatched;
        const done = currentRun.itemsProcessed + currentRun.itemsFailed;
        if (total > 0 && done >= total) {
          const watermark = yield* computeWatermarkForRun(sourceImpl, runId, runStore);
          yield* runCompletion.markRunComplete(runId, watermark);
        }
      }
```

### Test: verify typecheck passes
```bash
pnpm --filter @pokedojo/ingest typecheck
```

### Commit
```bash
git commit -m "fix(ingest): compute watermark in dispatch catch-up path"
```

---

## Task 4: Full verification

```bash
pnpm typecheck
pnpm lint
pnpm test
```
