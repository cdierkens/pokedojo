# Pipeline Orchestrator

**Date:** 2026-05-28
**Status:** Draft
**Depends on:** `2025-07-14-generalized-ingest-orchestration.md`, `2026-05-27-transformer-framework.md`

## Problem

The transformer pipeline (decision-trainer) processes items through multiple LLM passes sequentially. Each pass takes 30-60 seconds per item. With 54 items, processing everything in a single HTTP request times out (~43 minutes total). The newsletter pipeline has the same structural problem.

We need distributed execution: fan out items as Cloud Tasks, self-chain between passes, persist intermediates to BQ, and sink to Firestore only when app-ready.

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Abstraction location | Interface in `ingest-framework`, impl in `apps/ingest` | Mirrors Source/RunTracker pattern |
| Intermediate handoff | Firestore `pipeline_intermediates/{runId}/{pass}/{itemId}` | Instant reads for chaining; BQ streaming has ~90s visibility delay |
| Intermediate audit | BQ tables (one per pass) mirrored async | Analytics/debugging; not on the critical path |
| Chaining model | Self-chaining (each task enqueues next pass) | Passes are independent per-item; no cross-item dependencies |
| Data transfer | Pull (work handler reads previous pass from BQ) | Keeps Cloud Task payloads small (~1KB); idempotent re-reads |
| Progress tracking | Reuse RunTracker | Already solves unit status transitions + completion detection |
| Sink timing | Per-item immediately on final pass | No reason to hold finished scenarios for stragglers |
| Pass interface | Same `Pass<TInput, TOutput>` for local and distributed | Passes shouldn't know about infrastructure |
| Endpoint routing | Shared `/dispatch` + `/work` with discriminator | One set of infrastructure for sources and pipelines |
| Local mode | Existing `runner.ts` unchanged | Dev/testing runs all passes in-memory, no Cloud Tasks needed |

## Architecture

```
┌─────────────┐     POST /dispatch              ┌────────────────────┐
│  Scheduler  │ ─── { pipeline: "decision-     ▶│ PipelineDispatcher │
│  (daily)    │      trainer", params }         │                    │
└─────────────┘                                 │ 1. Source mutex
                                                │ 2. Read watermark
                                                │ 3. Query BQ for new items
                                                │ 4. Create Run (RunTracker)
                                                │ 5. Create pass-0 units
                                                │ 6. Enqueue Cloud Tasks (pass 0)
                                                └────────┬───────────┘
                                                         │
                                                ┌────────▼───────────┐
                                                │    Cloud Tasks     │
                                                │ (rate: 5/s, retry) │
                                                └────────┬───────────┘
                                                         │
┌────────────────────────────────────────────────────────▼──────────────┐
│  POST /work { runId, pipeline, passIndex: 0, itemId }                 │
│                                                                       │
│  PipelineWorker:                                                      │
│  1. Claim unit (RunTracker — idempotent)                              │
│  2. Pull input:                                                       │
│     - passIndex 0 → query raw_items from BQ by itemId                 │
│     - passIndex N → read pipeline_intermediates/{runId}/{prevPass}/... │
│  3. Execute pass: pass.execute([item], ctx)                           │
│  4. Atomic transaction:                                               │
│     a. Write output to pipeline_intermediates/{runId}/{pass}/{itemId}  │
│     b. Create child unit (pass N+1) if not final                      │
│     c. Mark current unit succeeded                                    │
│     d. Check run completion                                           │
│  5. If final pass → write to Firestore sink (status: draft)           │
│  6. If not final → enqueue next pass Cloud Task                       │
│  7. (Async) Stream output to BQ audit table                           │
└───────────────────────────────────────────────────────────────────────┘
```

## Types (ingest-framework)

```typescript
// packages/ingest-framework/src/pipeline.ts

import type { Effect } from "effect";

/** Configuration for a single pass within a distributed pipeline */
export interface PipelinePassConfig {
  /** Pass name (matches Pass.name) */
  readonly name: string;
  /** BQ table for intermediate output (e.g., "dt_extraction") */
  readonly outputTable: string;
  /** Whether this is the final pass (triggers sink) */
  readonly isFinal?: boolean;
}

/** A distributed pipeline definition */
export interface DistributedPipeline {
  readonly name: string;
  readonly description: string;
  /** Ordered pass configs — defines execution chain */
  readonly passes: readonly PipelinePassConfig[];
  /** BQ query for initial items (pass 0 input) */
  readonly inputQuery: (params: PipelineParams) => PipelineInputQuery;
  /** Firestore sink for final pass output */
  readonly sink?: PipelineSink;
}

/** Orchestrates distributed pipeline execution */
export interface PipelineOrchestrator {
  /** Dispatch: read BQ, create run, fan out pass-0 tasks */
  readonly dispatch: (
    pipelineName: string,
    params: Record<string, unknown>,
  ) => Effect.Effect<PipelineDispatchResult, PipelineDispatchError>;

  /** Work: execute one pass for one item, chain next */
  readonly work: (
    runId: string,
    pipelineName: string,
    passIndex: number,
    itemId: string,
  ) => Effect.Effect<PipelineWorkResult, PipelineWorkError>;
}

export interface PipelineDispatchResult {
  readonly runId: string;
  readonly itemCount: number;
  readonly passName: string;
  readonly dispatched: number;
}

export interface PipelineWorkResult {
  readonly itemId: string;
  readonly passName: string;
  readonly status: "succeeded" | "failed" | "already_processed";
  readonly chainedNext: boolean;
  readonly sinkWritten: boolean;
}
```

## Error Types

```typescript
// packages/ingest-framework/src/pipeline-errors.ts

import { Data } from "effect";

export class PipelineDispatchError extends Data.TaggedError("PipelineDispatchError")<{
  readonly message: string;
  readonly pipeline: string;
  readonly cause?: unknown;
}> {}

export class PipelineWorkError extends Data.TaggedError("PipelineWorkError")<{
  readonly message: string;
  readonly pipeline: string;
  readonly passName: string;
  readonly itemId: string;
  readonly cause?: unknown;
  /** Transient = Cloud Tasks should retry; permanent = mark failed */
  readonly retryable: boolean;
}> {}

export class PipelineInputReadError extends Data.TaggedError("PipelineInputReadError")<{
  readonly message: string;
  readonly table: string;
  readonly itemId: string;
}> {}

export class PipelineOutputWriteError extends Data.TaggedError("PipelineOutputWriteError")<{
  readonly message: string;
  readonly table: string;
  readonly itemId: string;
}> {}
```

## Intermediate Storage

### Firestore (handoff — critical path)

```
pipeline_intermediates/{runId}/{passName}/{itemId}
  → { output: <pass output JSON>, createdAt: Timestamp }
```

Used by the next pass to pull its input. Cleaned up after run completes (or TTL'd).

### BQ (audit — async, not on critical path)

```sql
CREATE TABLE pokedojo_ingest.dt_extraction (
  run_id STRING NOT NULL,
  item_id STRING NOT NULL,
  output_json STRING NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP()
);
-- Same for dt_annotation, dt_pro_replay
```

Written via streaming insert after pass succeeds. Used for debugging/analytics only.
Not read by the pipeline itself.

## Cloud Task Payload

```typescript
interface PipelineTaskPayload {
  readonly type: "pipeline";       // discriminator from source work
  readonly runId: string;
  readonly pipeline: string;       // "decision-trainer"
  readonly passIndex: number;      // 0, 1, 2
  readonly itemId: string;         // source_item_id
}
```

## Endpoint Routing

The existing `/work` handler gains a discriminator:

```typescript
// If body has `type: "pipeline"` → route to PipelineOrchestrator.work()
// If body has `source` field → route to existing WorkOrchestrator.work()
```

Similarly `/dispatch`:
```typescript
// If body has `pipeline` field → route to PipelineOrchestrator.dispatch()
// If body has `source` field → route to existing DispatchOrchestrator.dispatch()
```

## Layer Composition

```
PipelineOrchestratorLive
  → RunTracker (existing — unit tracking + completion)
  → Dispatcher (existing — Cloud Tasks enqueue)
  → BigQueryClient (read/write intermediates)
  → PipelineRegistry (resolves pipeline name → passes + config)
  → GeminiService (LLM for pass execution)
  → FirestoreClient (sink writes)
```

## RunTracker Extensions

Reuse existing RunTracker as the storage/service boundary, but add pipeline-specific methods:

```typescript
interface PipelineRunTrackerExtensions {
  /** Create initial units (pass-0) at dispatch time */
  createPipelineRun(runId: string, pipeline: string, itemIds: string[]): Effect<void, TrackerError>;

  /** Atomic: write intermediate, create child unit, mark current done */
  completeUnitAndChain(
    runId: string,
    unitId: string,
    childUnitId: string | null,  // null for final pass
  ): Effect<{ isRunComplete: boolean }, TrackerError>;

  /** Mark unit permanently failed (no chain) */
  failUnit(runId: string, unitId: string, error: string): Effect<{ isRunComplete: boolean }, TrackerError>;

  /** Find orphaned pending units for repair */
  findOrphanedUnits(runId: string): Effect<string[], TrackerError>;
}
```

## RunTracker Unit Naming

For pipelines, unit IDs encode item, pass, and optional child key:

```
unitId = `${itemId}:pass-${passIndex}`           // 1:1 passes
unitId = `${itemId}:pass-${passIndex}:${childKey}` // fan-out passes
```

Example (1:1): `GGwN-6ONIpw:pass-0`, `GGwN-6ONIpw:pass-1`
Example (fan-out): `GGwN-6ONIpw:pass-2:turn-3`, `GGwN-6ONIpw:pass-2:turn-7`

For the decision-trainer, pro-replay (pass 2) fans out — one annotation input
may produce multiple scenarios. Each scenario gets its own unit with a stable
child key derived from the scenario slug.

The "am I last?" check on run completion triggers when ALL units across ALL passes are terminal (succeeded or failed).

Alternative: Create units lazily — only pass-0 units at dispatch time, pass-1 units when pass-0 chains. This avoids pre-creating N×P units upfront and supports variable fan-out (one extraction may produce multiple annotation items).

**Chosen: Lazy unit creation.** Units for pass N+1 are created when pass N chains. This supports fan-out naturally (pro-replay produces multiple scenarios from one annotation input).

## Completion Detection

Since units are created lazily, completion is detected per-pass:
- Pass 0 complete: all dispatched pass-0 units are terminal
- When pass 0 completes AND all chained pass-1 units are terminal → pass 1 complete
- When final pass completes → run complete → update watermark

### Atomic Chain Operation

The critical invariant: **a unit is not terminal until its chain is durable.**

Each work handler performs this in a single Firestore transaction:
1. Write pass output to `pipeline_intermediates/`
2. Create child unit doc (pass N+1) with status `pending`
3. Increment `unitsCreated` counter on the run doc
4. Mark current unit as `succeeded` with `chainStatus: "enqueued"`
5. Return whether run is complete (all units terminal, no pending chains)

Only AFTER the transaction succeeds does the handler enqueue the Cloud Task.
If enqueue fails, the child unit exists in `pending` state — a repair sweep
(or Cloud Scheduler) can detect orphaned pending units and re-enqueue.

### Counters (replaces totalDispatched)

```typescript
interface PipelineRunDoc {
  unitsCreated: number;    // incremented atomically as units are created
  unitsTerminal: number;   // incremented when unit reaches succeeded/failed
  status: "running" | "completed" | "completed_with_errors" | "failed";
}
```

Run is complete when `unitsTerminal === unitsCreated` AND no unit has
`chainStatus: "pending"` (i.e., all non-final units have chained).

### Failure Policy

- If a pass fails permanently → unit marked `failed`, no chain created
- Failed items don't block run completion
- Watermark advances only for fully successful runs (all items succeeded)
- Runs with any failures get `status: "completed_with_errors"` — watermark stays put
- Failed items will be retried on next run (watermark didn't advance past them)

## Migration Path

1. Build PipelineOrchestrator (this spec)
2. Wire decision-trainer as first pipeline
3. Newsletter migrates later (optional — works fine in local mode for now)
4. Remove single-request transform handler (or keep as `/transform/local/...` for dev)

## Out of Scope

- Parallel pass execution (passes are strictly sequential per item)
- Cross-item dependencies (each item flows independently)
- DAG-shaped pipelines (linear chain only)
- Pipeline versioning / schema migrations
- UI for pipeline monitoring (CLI + Firestore console for now)
