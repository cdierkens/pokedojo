# Generalized Ingest Orchestration

**Date:** 2025-07-14
**Status:** Draft
**Depends on:** `2025-05-22-ingest-framework.md`, `2025-05-23-cloud-ingest-pipeline.md`

## Problem

The current ingest system has two disconnected patterns:
1. **Card sync** — uses `IngestSource` + `runIngest()` from `@pokedojo/ingest-framework`, but the Cloud Tasks dispatcher (`apps/ingest`) is hardcoded to card-specific logic
2. **Newsletter adapters** — standalone functions that bypass the framework entirely

Both need the same orchestration: watermarks → discover → fan-out → work → persist → advance watermark. This spec defines THE canonical pattern that all data sources follow.

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Run tracking | Firestore `ingest_runs` + per-unit subcollection | Atomic increments + idempotent retry handling |
| Raw data persistence | BigQuery streaming inserts | Works at any work-unit granularity, no load-job quota concerns, negligible cost at our volumes |
| Source registration | Code registry (TypeScript map) | Type-safe, no runtime config needed |
| Route structure | Flat (`/dispatch`, `/work`) | Simple, source in payload |
| Worker coordination | "Am I last?" Firestore transaction (idempotent per unit) | No polling, no external scheduler needed |
| Dedup strategy | Task naming + idempotent unit status transitions | Cloud Tasks lacks native dedup; retries are no-ops via unit state machine |
| Watermark storage | Part of completed Run doc in Firestore | Natural — "where did we leave off?" = "what did the last successful run cover?" |
| Source mutex | Refuse new run if one is already "running" for that source | Prevents concurrent dispatches from same watermark |
| Work unit granularity | Fine-grained (per card, per post, per item) | Cloud Tasks handles concurrency/retry per item |

## Architecture

```
┌─────────────┐     POST /dispatch       ┌───────────────┐
│  Trigger    │ ──── { source, params } ──▶│  Dispatcher   │
│ (Scheduler/ │                           │               │
│  Manual)    │                           │ 1. Source mutex: refuse if already running
└─────────────┘                           │ 2. Read watermark (last completed Run)
                                          │ 3. Call source.discover(watermark, params)
                                          │ 4. If 0 units → complete immediately, return
                                          │ 5. Create Run { status: running }
                                          │ 6. Create unit docs (pending) in subcollection
                                          │ 7. Enqueue tasks to Cloud Tasks
                                          │ 8. Set totalDispatched = enqueue success count
                                          └───────┬───────┘
                                                  │
                                          ┌───────▼───────┐
                                          │  Cloud Tasks  │
                                          │ (rate limit,  │
                                          │  retry,       │
                                          │  concurrency) │
                                          └───────┬───────┘
                                                  │
                                     POST /work { source, runId, unit }
                                                  │
                                          ┌───────▼───────┐
                                          │    Worker     │
                                          │               │
                                          │ 1. Check unit status (idempotent gate)
                                          │ 2. Call source.work(unit)
                                          │ 3. BigQuery streaming insert
                                          │ 4. Transition unit: pending → succeeded/failed
                                          │ 5. Increment Run aggregate counter (atomic)
                                          │ 6. If completed+failed == total → mark run done
                                          └───────────────┘
```

## Interfaces

### Source (replaces current `IngestSource`)

```typescript
/** A registered data source for the ingest pipeline */
interface Source<TParams = unknown> {
  /** Unique identifier (e.g., "tcgdex-cards", "reddit", "youtube") */
  readonly name: string;

  /**
   * Discover work units to process.
   * Receives the watermark (last completed Run) and trigger params.
   * Returns work units to be dispatched — one per item (card, post, video, etc.)
   */
  readonly discover: (ctx: DiscoverContext<TParams>) => Effect<WorkUnit[], DiscoverError>;

  /**
   * Process a single work unit. Responsible for:
   * - Fetching data for this item
   * - Transforming to BigQuery row format
   * - Writing to BigQuery via streaming insert
   *
   * Must be idempotent — Cloud Tasks guarantees at-least-once delivery,
   * and the orchestration layer gates retries via unit status, but the
   * BigQuery write itself should tolerate duplicates gracefully.
   */
  readonly work: (unit: WorkUnit, ctx: WorkContext) => Effect<WorkResult, WorkError>;

  /**
   * Compute the watermark to store when the run completes.
   * Called by the "last worker" after all units reach terminal state.
   * Returns an opaque record stored on the Run doc for next dispatch to read.
   *
   * If omitted, no watermark is stored (source relies on params for cursor).
   */
  readonly computeWatermark?: (ctx: WatermarkContext) => Effect<Record<string, unknown>, never>;
}

interface DiscoverContext<TParams = unknown> {
  /** Last completed run for this source (null on first run) */
  readonly lastRun: IngestRun | null;
  /** Parameters from the trigger (limits, date ranges, cursors, etc.) */
  readonly params: TParams;
}

interface WorkContext {
  /** The run this unit belongs to */
  readonly runId: string;
  /** Source name (for BigQuery table routing, logging) */
  readonly source: string;
}

interface WorkResult {
  /** Number of rows written to BigQuery */
  readonly rowsWritten: number;
}

interface WatermarkContext {
  /** The run that just completed */
  readonly run: IngestRun;
  /** Params that triggered this run */
  readonly params: Record<string, unknown>;
}
```

### Run Record (Firestore)

```typescript
interface IngestRun {
  readonly id: string;             // "{source}-{timestamp}"
  readonly source: string;
  readonly status: "running" | "completed" | "completed_with_errors" | "failed";
  readonly startedAt: Date;
  readonly completedAt: Date | null;

  // Dispatch metadata
  readonly totalDispatched: number; // Set AFTER enqueue (actual success count)
  readonly completed: number;       // Incremented by workers (idempotent per unit)
  readonly failed: number;          // Incremented by workers (idempotent per unit)

  // Watermark data (source-specific, opaque to orchestration)
  readonly watermark?: Record<string, unknown>;

  // Error accumulation
  readonly errors: readonly string[];

  // Trigger params (for debugging/replay)
  readonly params?: Record<string, unknown>;
}
```

### Unit Record (Firestore subcollection: `ingest_runs/{runId}/units/{unitId}`)

```typescript
interface UnitRecord {
  readonly id: string;          // Same as WorkUnit.id
  readonly status: "pending" | "succeeded" | "failed";
  readonly error?: string;      // Set on failure
  readonly rowsWritten?: number; // Set on success
  readonly updatedAt: Date;
}
```

Workers transition units `pending → succeeded` or `pending → failed`. A unit already in terminal state is a no-op (idempotent retry gate).

### Source Registry

```typescript
// apps/ingest/src/sources/registry.ts
const sourceRegistry: Record<string, Source> = {
  "tcgdex-cards": tcgdexCardsSource,
  "reddit": redditSource,
  "youtube": youtubeSource,
  "limitless": limitlessSource,
  "pokebeach": pokebeachSource,
  "pokemon-com": pokemonComSource,
};

/** Look up a source by name (used by both dispatch and work handlers) */
export const getSource = (name: string): Source | undefined =>
  sourceRegistry[name];
```

## Dispatcher Flow (POST /dispatch)

```typescript
// Pseudocode for the dispatch handler
handler({ source, params }) {
  1. const src = getSource(source) ?? fail("Unknown source")

  // Source mutex: prevent concurrent runs
  2. const activeRun = await RunTracker.getActiveRun(source)
     if (activeRun) fail("Run already active for this source")

  3. const lastRun = await RunTracker.getLastCompletedRun(source)  // watermark
  4. const units = await src.discover({ lastRun, params })

  // Zero-unit short circuit
  5. if (units.length === 0) {
       await RunTracker.createCompletedRun(source, { totalDispatched: 0, params })
       return { runId, dispatched: 0 }
     }

  6. const run = await RunTracker.startRun(source, { params })

  // Create unit docs in subcollection (all "pending")
  7. await RunTracker.createUnits(run.id, units)

  // Enqueue to Cloud Tasks — track actual successes
  8. const { dispatched, failed } = await CloudTasks.enqueue(units.map(unit => ({
       name: `${source}-${run.id}-${unit.id}`,  // dedup within 1hr
       payload: { source, runId: run.id, unit }
     })))

  // Set totalDispatched to ACTUAL enqueue success count
  9. await RunTracker.setTotalDispatched(run.id, dispatched)

  // If some units failed to enqueue, mark those units as failed
  10. if (failed > 0) {
        await RunTracker.markEnqueueFailures(run.id, failedUnitIds)
      }

  11. return { runId: run.id, dispatched }
}
```

## Worker Flow (POST /work)

```typescript
// Pseudocode for the work handler
handler({ source, runId, unit }) {
  1. const src = getSource(source) ?? fail("Unknown source")

  // Idempotent gate: check unit status
  2. const unitStatus = await RunTracker.getUnitStatus(runId, unit.id)
     if (unitStatus !== "pending") return { skipped: true }  // already processed (retry)

  3. try {
       const result = await src.work(unit, { runId, source })

       // Atomic: transition unit + increment aggregate
       4. const { isComplete } = await RunTracker.transitionUnit(runId, unit.id, {
            status: "succeeded",
            rowsWritten: result.rowsWritten
          })

       5. if (isComplete) {
            // Optionally compute watermark
            const watermark = src.computeWatermark
              ? await src.computeWatermark({ run, params: run.params })
              : undefined
            await RunTracker.markRunComplete(runId, watermark)
          }

       6. return { success: true, rowsWritten: result.rowsWritten }

     } catch (error) {
      // Classify error: transient (network, timeout) vs permanent (bad data, 404)
      const isTransient = isTransientError(error);

      // If transient AND unit is still pending, let Cloud Tasks retry
      if (isTransient) {
        const unit = await RunTracker.getUnitStatus(runId, unit.id);
        if (unit === "pending") {
          // Return non-2xx — Cloud Tasks will retry with backoff
          throw new TransientError(error.message);
        }
      }

      // Permanent failure or unit already terminal — record and return 200
      7. const { isComplete } = await RunTracker.transitionUnit(runId, unit.id, {
            status: "failed",
            error: error.message
          })

      8. if (isComplete) {
            await RunTracker.markRunComplete(runId)  // completes with errors
          }

      9. return { success: false, error: error.message }
     }
}
```

**Key insight on retries:** Workers distinguish transient vs permanent failures:
- **Transient** (network timeout, rate limit, 5xx from upstream): return non-2xx if unit is still `pending` → Cloud Tasks retries with backoff
- **Permanent** (bad data, 404, parse error): record failure, return 200 → no retry
- **Already terminal** (retry hit after success/failure recorded): return 200 immediately → idempotent gate

## RunTracker Changes

The existing `RunTracker` service needs these additions:

```typescript
interface RunTracker {
  // Existing
  getLastRun(source: string): Effect<IngestRun | null, TrackerError>;
  startRun(source: string): Effect<IngestRun, TrackerError>;
  completeRun(runId: string, stats: RunStats): Effect<void, TrackerError>;

  // New: distributed worker support
  getActiveRun(source: string): Effect<IngestRun | null, TrackerError>;
  getLastCompletedRun(source: string): Effect<IngestRun | null, TrackerError>;
  startRunWithParams(source: string, params?: Record<string, unknown>): Effect<IngestRun, TrackerError>;
  createUnits(runId: string, units: WorkUnit[]): Effect<void, TrackerError>;
  setTotalDispatched(runId: string, count: number): Effect<void, TrackerError>;
  markEnqueueFailures(runId: string, unitIds: string[]): Effect<void, TrackerError>;
  getUnitStatus(runId: string, unitId: string): Effect<UnitStatus, TrackerError>;
  transitionUnit(runId: string, unitId: string, result: UnitTransition): Effect<{ isComplete: boolean }, TrackerError>;
  markRunComplete(runId: string, watermark?: Record<string, unknown>): Effect<void, TrackerError>;
  createCompletedRun(source: string, meta: { totalDispatched: 0, params?: Record<string, unknown> }): Effect<IngestRun, TrackerError>;
}

type UnitStatus = "pending" | "succeeded" | "failed";

interface UnitTransition {
  readonly status: "succeeded" | "failed";
  readonly error?: string;
  readonly rowsWritten?: number;
}
```

### `transitionUnit` Implementation (Firestore Transaction)

```typescript
// Atomic: transition unit state + increment aggregate + check completion
transitionUnit(runId, unitId, result) {
  return firestore.runTransaction(async (tx) => {
    const unitRef = db.collection("ingest_runs").doc(runId).collection("units").doc(unitId);
    const runRef = db.collection("ingest_runs").doc(runId);

    const [unitDoc, runDoc] = await Promise.all([tx.get(unitRef), tx.get(runRef)]);
    const unitData = unitDoc.data();
    const runData = runDoc.data();

    // Idempotent gate: only transition from "pending"
    if (unitData.status !== "pending") {
      // Already terminal — no-op, just return current completion state
      return { isComplete: (runData.completed + runData.failed) >= runData.totalDispatched };
    }

    // Transition unit to terminal state
    tx.update(unitRef, {
      status: result.status,
      error: result.error ?? null,
      rowsWritten: result.rowsWritten ?? null,
      updatedAt: new Date(),
    });

    // Increment aggregate counter on run
    const field = result.status === "succeeded" ? "completed" : "failed";
    const newCompleted = runData.completed + (result.status === "succeeded" ? 1 : 0);
    const newFailed = runData.failed + (result.status === "failed" ? 1 : 0);

    const runUpdate: Record<string, unknown> = { [field]: runData[field] + 1 };
    if (result.status === "failed" && result.error) {
      runUpdate.errors = [...runData.errors, result.error];
    }
    tx.update(runRef, runUpdate);

    const isComplete = (newCompleted + newFailed) >= runData.totalDispatched;
    return { isComplete };
  });
}
```

### `markRunComplete` Implementation

```typescript
markRunComplete(runId, watermark?) {
  return firestore.runTransaction(async (tx) => {
    const runRef = db.collection("ingest_runs").doc(runId);
    const runDoc = await tx.get(runRef);
    const data = runDoc.data();

    // Only complete if still "running" (prevent double-completion race)
    if (data.status !== "running") return;

    const status = data.failed > 0 ? "completed_with_errors" : "completed";
    tx.update(runRef, {
      status,
      completedAt: new Date(),
      ...(watermark ? { watermark } : {}),
    });
  });
}
```

## BigQuery Write (Worker Responsibility)

Each worker writes its results to BigQuery using streaming inserts:

```typescript
// Inside source.work()
const rows = transformToBigQueryRows(rawData);
await bigquery
  .dataset("pokedojo_ingest")
  .table("raw_items")
  .insert(rows);
```

**Cost:** Streaming inserts are $0.01/200MB. At our volumes (< 1MB per worker, < 1000 workers/day), this is negligible (< $0.05/month).

**Dedup strategy:** Each row includes a deterministic `insert_id` derived from `source + source_item_id + content_hash`. BigQuery's streaming buffer deduplicates on `insertId` for best-effort dedup within a few minutes. For exact dedup on reads, use `QUALIFY ROW_NUMBER() OVER (PARTITION BY source_item_id ORDER BY ingested_at DESC) = 1`.

## Idempotency

Workers must be idempotent because:
1. Cloud Tasks guarantees at-least-once (may deliver twice on timeout)
2. Task naming prevents re-dispatch within 1 hour, but not beyond

**Strategy (layered):**

1. **Unit status gate (Firestore):** Before doing any work, check if unit is still `pending`. If already `succeeded`/`failed`, return 200 immediately. This prevents re-executing expensive work on retry.

2. **BigQuery insertId:** Streaming inserts use `insertId = source:source_item_id:content_hash` for best-effort dedup in the streaming buffer (~minutes window).

3. **Read-time dedup (query pattern):** For analytics queries, use:
   ```sql
   SELECT * FROM `raw_items`
   QUALIFY ROW_NUMBER() OVER (PARTITION BY source_item_id ORDER BY ingested_at DESC) = 1
   ```

The Firestore gate is the primary idempotency mechanism. BigQuery dedup is defense-in-depth for edge cases (e.g., worker writes to BQ successfully but crashes before updating Firestore).

## Migration Path

### Phase 1: Orchestration infrastructure
- New `RunTracker` methods (startRunWithTotal, recordCompletion, markRunComplete)
- Source registry + Source interface
- Updated dispatch/work handlers (generic, source-routed)

### Phase 2: Card sync migration
- Wrap existing card sync logic as a `Source` implementation
- discover = list sets (existing `discoverCardSets`)
- work = fetch set cards + BigQuery load (adapt existing `fetchAndLoad`)
- Remove hardcoded card logic from handlers

### Phase 3: Newsletter adapter migration
- Each adapter (reddit, youtube, limitless, pokebeach, pokemon-com) becomes a `Source`
- discover = determine what to fetch based on watermark/params
- work = fetch data + BigQuery load

### Phase 4: Cloud Scheduler triggers
- Set up scheduled dispatch calls per source
- Cards: daily
- Newsletter adapters: configurable per source (hourly, daily, etc.)

## Differences from Current `IngestSource`

| Current (`IngestSource`) | New (`Source`) |
|--------------------------|----------------|
| discover returns `Stream<WorkUnit>` | discover returns `Effect<WorkUnit[]>` (bounded, collected before dispatch) |
| fetch + transform are separate methods | Combined in `work` (worker handles fetch + transform + persist) |
| `OutputItem` targets Firestore (collection + docId) | Worker writes to BigQuery via streaming insert |
| Runner orchestrates locally (single process) | Dispatcher + Cloud Tasks orchestrate (distributed) |
| Single-process concurrency (`Effect.forEach`) | Per-worker Cloud Tasks concurrency (queue-managed) |
| `BatchLoader` service for Firestore writes | Worker self-manages BigQuery writes |
| `shouldProcess` filter (change detection) | Unit status gate handles retries; source can filter in `discover` |
| `RunContext.budget` for API call limits | Cloud Tasks queue rate limits replace budget concept |
| No source mutex | Source mutex prevents concurrent runs |
| No per-unit tracking | Unit subcollection for idempotent retry handling |

The `IngestSource` interface in `packages/ingest-framework` will be replaced by `Source`. The framework package itself becomes the home for the new orchestration types and RunTracker enhancements.

## Existing Code to Retire

Once migration is complete:
- `packages/ingest-framework/src/runner.ts` — replaced by dispatcher + worker pattern
- `packages/ingest-framework/src/batch-loader.ts` — replaced by per-worker BigQuery writes
- `apps/ingest/src/services/card-sync.ts` — refactored into `sources/tcgdex-cards.ts`
- `apps/ingest/src/handlers/dispatch.ts` — rewritten as generic dispatcher
- `apps/ingest/src/handlers/work.ts` — rewritten as generic worker

## Files to Create/Modify

### New
- `apps/ingest/src/sources/registry.ts` — Source registry
- `apps/ingest/src/sources/types.ts` — Source, DiscoverContext, WorkContext, WorkResult interfaces
- `apps/ingest/src/sources/tcgdex-cards.ts` — Card sync as a Source
- `apps/ingest/src/sources/reddit.ts` — Reddit adapter as a Source
- `apps/ingest/src/sources/youtube.ts` — YouTube adapter as a Source
- (etc. for each adapter)

### Modified
- `packages/ingest-framework/src/run-tracker.ts` — Add distributed worker methods
- `apps/ingest/src/handlers/dispatch.ts` — Generic source-routed dispatcher
- `apps/ingest/src/handlers/work.ts` — Generic source-routed worker
- `apps/ingest/src/services/cloud-dispatcher.ts` — Include runId in task payload
- `infra/ingest.ts` — (Optional) additional queue for newsletter sources

## Resolved Questions

1. **Cloud Tasks queue strategy:** Start with one shared queue. Add per-source queues when rate limit differences become a problem.

2. **BigQuery table schema:** Generic envelope table. One `raw_items` table for all sources with `source`, `run_id`, `unit_id`, `entity_type`, `source_item_id`, `payload JSON`, `ingested_at`. Sources differ in payload shape, which is opaque JSON.

3. **Watermark shape:** Each source defines its own watermark semantics. Orchestration treats it as opaque `Record<string, unknown>`.

4. **Retry semantics:** Workers return 500 for transient failures when unit is still `pending` (allows Cloud Tasks automatic retry). Return 200 for permanent failures (records result, no retry). Return 200 if unit is already terminal (idempotent gate).

## Remaining Open Question

1. **Per-source Cloud Tasks queue?** Deferred — start with one queue, split later if rate limiting between sources becomes an issue.
