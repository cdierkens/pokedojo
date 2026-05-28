# Unified Transformer Architecture

## Overview

A shared pipeline runner that reads raw ingest data from BigQuery, runs multi-pass AI transformations, and writes final output to Firestore. Each transformer is a `Pipeline` definition with its own passes, input query, and output sink.

## Context

The ingest service runs on Cloud Scheduler crons, collecting raw items from multiple sources (YouTube, Limitless, PokéBeach, Reddit, Twitter, Pokemon.com, TCGdex) into `pokedojo_ingest.raw_items` in BigQuery (~38K items as of May 2026).

Transformers consume this raw data to produce derived, consumer-facing content:
- **Newsletter** — weekly digest editions from articles, posts, and videos
- **Decision Trainer** — game scenarios from VOD transcripts

## Architecture

```
Cloud Scheduler (timers)
  │
  ├── newsletter: weekly (Sunday)
  └── decision-trainer: daily
          │
          ▼
┌──────────────────────────────┐
│     TransformerRunner        │
│  1. Read watermark from FS   │
│  2. Query BQ (since wmark)   │
│  3. Run Pipeline passes      │
│  4. Write intermediates→BQ   │
│  5. Write final output→Sink  │
│  6. Update watermark in FS   │
└──────────────────────────────┘
          │
          ▼
┌──────────────────────────────┐
│  BigQuery: pokedojo_ingest   │
│  .raw_items (input)          │
│  .pass_outputs_* (debug)     │
└──────────────────────────────┘
          │
          ▼
┌──────────────────────────────┐
│  Firestore (final output)    │
│  • newsletter_editions       │
│  • scenarios                 │
│  • transformer_runs (wmark)  │
└──────────────────────────────┘
```

## Types

### Pipeline (extended)

```typescript
export interface Pipeline {
  readonly name: string;
  readonly description: string;
  /** Cron expression for scheduling. Null = manual only. */
  readonly schedule: string | null;
  /** How to query raw_items for this pipeline's input */
  readonly inputQuery: (params: PipelineParams) => PipelineInputQuery;
  /** Ordered transformation passes */
  readonly passes: readonly Pass<any, any>[];
  /** Where to write final output (Firestore). Omit for dry-run only. */
  readonly sink?: PipelineSink;
}

export interface PipelineParams {
  /** Override: process since this date instead of watermark */
  readonly since?: string;
  /** Override: force run even if watermark is recent */
  readonly force?: boolean;
  /** Additional pipeline-specific params */
  readonly [key: string]: unknown;
}
```

### PipelineInputQuery (existing, unchanged)

```typescript
export interface PipelineInputQuery {
  readonly table?: string;           // default: "raw_items"
  readonly contentType?: string;     // e.g., "vod_transcript"
  readonly source?: string;          // e.g., "youtube"
  readonly since?: string;           // ISO timestamp (from watermark)
  readonly limit?: number;
  readonly categories?: string[];    // filter by category field
}
```

### PipelineSink (new)

```typescript
export interface PipelineSink {
  /** Write final pipeline output to the destination store */
  readonly write: (
    outputs: readonly unknown[],
    ctx: SinkContext,
  ) => Effect.Effect<SinkResult, SinkWriteError>;
}

export interface SinkContext {
  readonly runId: string;
  readonly pipelineName: string;
  readonly params: PipelineParams;
}

export interface SinkResult {
  readonly documentsWritten: number;
  readonly collection: string;
}

export class SinkWriteError extends Data.TaggedError("SinkWriteError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}
```

### TransformerRun (watermark tracking)

```typescript
// Firestore collection: transformer_runs/{pipelineName}
export interface TransformerRun {
  readonly pipelineName: string;
  readonly lastRunAt: string;           // ISO timestamp
  readonly lastWatermark: string;       // newest ingested_at processed
  readonly status: "completed" | "failed";
  readonly itemsProcessed: number;
  readonly outputCount: number;
  readonly errors: string[];
}
```

### Pass (unchanged)

```typescript
export interface Pass<TInput, TOutput> {
  readonly name: string;
  readonly outputSchema: Schema.Schema.Any;
  readonly outputTable?: string;  // BQ table for intermediates
  readonly execute: (
    input: readonly TInput[],
    ctx: PassContext,
  ) => Effect.Effect<readonly TOutput[], PassExecutionError>;
}
```

### PassContext (extended)

```typescript
export interface PassContext {
  readonly runId: string;
  readonly llm: GeminiServiceApi;
  readonly params: PipelineParams;
  readonly passOutputs: Record<string, readonly unknown[]>;
  /** Raw items metadata for passes that need source context */
  readonly rawItems?: readonly RawItemRow[];
  /** Decklists (decision-trainer specific) */
  readonly decklists?: { playerA: ...; playerB: ... };
}
```

## Pipeline Definitions

### Newsletter Pipeline

```typescript
const newsletterPipeline: Pipeline = {
  name: "newsletter",
  description: "Weekly digest from articles, posts, and community content",
  schedule: "0 6 * * 0",  // Sunday 6am
  inputQuery: (params) => ({
    contentType: undefined,  // multiple types
    categories: ["news", "strategy", "tournament-results", "meta-analysis", "community"],
    source: undefined,       // all sources
    since: params.since,
    limit: 200,
  }),
  passes: [clusterPass, rankPass, writePass],
  sink: newsletterSink,
};
```

**Input filter:** All content types EXCEPT `card` and `deck_list` (those are reference data, not news).

**Passes:**
1. **cluster** — Groups raw items by topic using Gemini Flash
2. **rank** — Scores clusters, selects top 5-7 stories
3. **write** — Generates editorial blurbs with Gemini Pro

**Sink:** Writes `EditionDocument` to `newsletter_editions` collection.

### Decision Trainer Pipeline

```typescript
const decisionTrainerPipeline: Pipeline = {
  name: "decision-trainer",
  description: "Generate game scenarios from pro VOD transcripts",
  schedule: "0 2 * * *",  // Daily 2am
  inputQuery: (params) => ({
    contentType: "vod_transcript",
    source: "youtube",
    since: params.since,
    limit: 10,  // process up to 10 transcripts per run
  }),
  passes: [extractPass, annotatePass, scenarioPass],
  sink: scenarioSink,
};
```

**Input filter:** `content_type = 'vod_transcript'` from YouTube source.

**Passes:**
1. **extract** — Identify decision points/turns from transcript
2. **annotate** — Add strategic context, card names, board states
3. **scenario** — Generate playable scenarios with choices

**Sink:** Writes `DecisionScenario` docs to `scenarios` collection.

## TransformerRunner (orchestration)

```typescript
const runTransformer = (
  pipeline: Pipeline,
  params: PipelineParams,
) => Effect.gen(function* () {
  const runId = randomUUID();
  
  // 1. Read watermark
  const lastRun = yield* getLastRun(pipeline.name);
  const since = params.since ?? lastRun?.lastWatermark ?? null;
  
  // 2. Query BigQuery
  const query = pipeline.inputQuery({ ...params, since });
  const rawItems = yield* queryRawItems(query);
  
  if (rawItems.length === 0) {
    yield* Effect.logInfo("No new items — skipping");
    return;
  }
  
  // 3. Run pipeline passes
  const ctx: PassContext = { runId, llm, params, passOutputs: {}, rawItems };
  const result = yield* runPipeline({ ctx, input: rawItems, passes: pipeline.passes, writeToBQ });
  
  // 4. Write to sink
  if (pipeline.sink && result.status !== "failed") {
    yield* pipeline.sink.write(result.outputs, { runId, pipelineName: pipeline.name, params });
  }
  
  // 5. Update watermark
  const newestItem = maxBy(rawItems, r => r.ingested_at);
  yield* saveTransformerRun({
    pipelineName: pipeline.name,
    lastRunAt: new Date().toISOString(),
    lastWatermark: newestItem.ingested_at,
    status: result.status === "failed" ? "failed" : "completed",
    itemsProcessed: rawItems.length,
    outputCount: result.outputs.length,
    errors: result.passResults.flatMap(p => p.errors),
  });
});
```

## CLI Interface

```bash
# Run a specific transformer
pnpm dev transform --pipeline newsletter
pnpm dev transform --pipeline decision-trainer

# Override watermark (reprocess from date)
pnpm dev transform --pipeline newsletter --since 2026-05-20

# Force run (ignore "not enough items" checks)
pnpm dev transform --pipeline newsletter --force

# Dry run (no sink write, no watermark update)
pnpm dev transform --pipeline newsletter --dry-run

# Output to file (for inspection)
pnpm dev transform --pipeline decision-trainer --output /tmp/scenarios.json

# Legacy file-based input (decision trainer only)
pnpm dev transform /path/to/transcript.md
```

## File Structure

```
apps/ingest/src/transform/
├── types.ts                    # Pipeline, Pass, Sink types (extended)
├── errors.ts                   # PassExecutionError, SinkWriteError
├── runner.ts                   # runPipeline (existing, unchanged)
├── transformer-runner.ts       # NEW: orchestration (watermark + BQ query + sink)
├── watermark.ts                # NEW: Firestore transformer_runs CRUD
├── registry.ts                 # NEW: pipeline registry (name → Pipeline)
├── decision-trainer/
│   ├── pipeline.ts             # decisionTrainerPipeline definition
│   ├── pass-extract.ts         # (existing: pass-pro-replay.ts renamed)
│   ├── pass-annotate.ts        # (existing)
│   ├── pass-scenario.ts        # (existing)
│   └── sink.ts                 # NEW: writes scenarios to Firestore
└── newsletter/
    ├── pipeline.ts             # NEW: newsletterPipeline definition
    ├── pass-cluster.ts         # MOVED from src/summarize/cluster.ts
    ├── pass-rank.ts            # MOVED from src/summarize/rank.ts
    ├── pass-write.ts           # MOVED from src/summarize/write.ts
    └── sink.ts                 # NEW: writes editions to Firestore
```

## Migration Plan

1. **Extend types** — Add `PipelineSink`, `TransformerRun`, `PipelineParams` to `transform/types.ts`
2. **Build watermark service** — `transform/watermark.ts` (Firestore CRUD)
3. **Build TransformerRunner** — `transform/transformer-runner.ts` (orchestration)
4. **Build pipeline registry** — maps name → Pipeline, used by CLI
5. **Refactor newsletter passes** — Move `src/summarize/{cluster,rank,write}.ts` → `src/transform/newsletter/` and conform to `Pass` interface
6. **Add newsletter sink** — Write `EditionDocument` to Firestore
7. **Add decision-trainer sink** — Extract existing Firestore write logic
8. **Update CLI** — Unified `--pipeline` flag, watermark-based BQ query
9. **Wire BQ input for decision trainer** — Replace file-read with BQ `vod_transcript` query

## Out of Scope

- Cloud Scheduler deployment (stays manual/Pulumi for now)
- Approval workflow (editions start as "draft")
- Email sending (newsletter is web-only for now)
- Retry/backfill logic (manual `--since` override suffices)
- Monitoring/alerting (log-based for now)

## Error Handling

- Pipeline passes use `PassExecutionError` (existing)
- Sink uses `SinkWriteError` (new)
- Watermark uses `WatermarkError` (new)
- BQ query uses `BigQueryReadError` (existing)
- All errors are `Data.TaggedError` — explicit in Effect types
- Failed runs update watermark with `status: "failed"` — next run retries from same point

## Testing Strategy

- Unit tests for each pass (existing pattern — mock LLM responses)
- Integration test for TransformerRunner (mock BQ + mock Firestore)
- Watermark service tests (mock Firestore)
- Sink tests (mock Firestore, verify document shape)
- E2E: run pipeline against real BQ data with `--dry-run` flag
