# Spec: Card Sync via Generalized Orchestration

## Goal

Wire card ingestion through the full orchestration path end-to-end:
`POST /dispatch` → Cloud Tasks → `POST /work` → BigQuery.

This proves the generalized orchestration pattern with a known data source (TCGdex cards)
that has existing data to validate against.

## Vertical Slice

**What behaves differently after merge:**

- `POST /dispatch { source: "tcgdex" }` discovers cards, creates run + unit records in
  Firestore, enqueues Cloud Tasks, tracks dispatch count
- Cloud Tasks deliver `POST /work { source, runId, unit }` — worker fetches card from
  TCGdex, transforms to RawItemRow, writes to BigQuery, transitions unit status, detects
  run completion
- BigQuery `raw_items` table has card data queryable by `source = "tcgdex"`
- Run tracker shows completed run with watermark

## Schema Refactor: `raw_items`

Drop source-specific columns from the root. Everything non-universal goes in `metadata`.

### Before (13 root columns + metadata)

```
row_id, source_item_id, canonical_url, original_url, content_hash, run_id,
source, category, title, summary, published_at, ingested_at, score, views,
comments, tags, image_url, metadata
```

### After (10 root columns + metadata)

```
row_id, source_item_id, content_hash, run_id, source, category, title,
published_at, ingested_at, tags, metadata
```

**Dropped:** `canonical_url`, `original_url`, `summary`, `score`, `views`, `comments`, `image_url`

**Rationale:**
- `canonical_url` / `original_url` — not all sources have URLs (cards don't). Move to metadata.
- `summary`, `score`, `views`, `comments`, `image_url` — engagement/editorial fields. Source-specific.

**Migration:** Drop the table via Pulumi, recreate with new schema. Re-ingest all data.

### Updated Pulumi Schema

```typescript
[
  { name: "row_id", type: "STRING", mode: "REQUIRED" },
  { name: "source_item_id", type: "STRING", mode: "REQUIRED" },
  { name: "content_hash", type: "STRING", mode: "REQUIRED" },
  { name: "run_id", type: "STRING", mode: "REQUIRED" },
  { name: "source", type: "STRING", mode: "REQUIRED" },
  { name: "category", type: "STRING", mode: "REQUIRED" },
  { name: "title", type: "STRING", mode: "REQUIRED" },
  { name: "published_at", type: "TIMESTAMP", mode: "REQUIRED" },
  { name: "ingested_at", type: "TIMESTAMP", mode: "REQUIRED" },
  { name: "tags", type: "STRING", mode: "REPEATED" },
  { name: "metadata", type: "JSON", mode: "NULLABLE" },
]
```

### Source/Category Literals

```typescript
// Source: adapter identity
"reddit" | "youtube" | "limitless" | "pokebeach" | "pokemon-com" | "tcgdex"

// Category: content classification
"community" | "event-announcement" | "meta-analysis" | "news" |
"rules-update" | "set-reveal" | "strategy" | "tournament-results" | "core"
```

## Source Registry

Effect service that maps source names to `Source` implementations.

```typescript
interface SourceRegistry {
  readonly get: (name: string) => Effect<Source, UnknownSourceError>;
  readonly list: () => readonly string[];
}

// Each source is constructed inside a Layer that captures its dependencies.
// This lets Source.work() stay `Effect<WorkResult, WorkError>` (no R parameter)
// while still using BigQueryIngest, HTTP clients, etc. internally.
const SourceRegistryLive = Layer.effect(
  SourceRegistry,
  Effect.gen(function* () {
    const bqIngest = yield* BigQueryIngest;
    const sources = new Map<string, Source>([
      ["tcgdex", makeTcgdexCardSource({ bqIngest })],
    ]);
    return {
      get: (name) => sources.has(name)
        ? Effect.succeed(sources.get(name)!)
        : Effect.fail(new UnknownSourceError({ source: name })),
      list: () => [...sources.keys()],
    };
  })
);
```

**Key pattern:** Sources receive their dependencies at construction time (closure capture),
not via Effect's R parameter. This keeps the `Source` interface simple and uniform while
allowing each source to have different deps.

## TCGdex Card Source

Implements `Source` interface from `packages/ingest-framework/src/source.ts`.

```typescript
const tcgdexCardSource: Source<CardParams> = {
  name: "tcgdex",

  discover: (ctx) => Effect.gen(function* () {
    // Fetch sets from TCGdex, filter by TCGDEX_TO_LIVE mapping
    // Apply ctx.params.setLimit / ctx.params.limit
    // Return WorkUnit[] (one per card)
  }),

  work: (unit, ctx) => Effect.gen(function* () {
    // 1. Fetch card from TCGdex API
    // 2. Transform to RawItemRow (card data in metadata JSON)
    // 3. Write single row to BigQuery
    // 4. Return { rowsWritten: 1 }
  }),

  computeWatermark: (ctx) => Effect.succeed({
    lastRunAt: new Date().toISOString(),
    setsProcessed: ctx.run.metadata?.setsProcessed ?? [],
  }),
};
```

### Card → RawItemRow Mapping

```typescript
{
  row_id: `tcgdex:${cardId}:${runId}`,
  source_item_id: cardId,          // e.g., "sv04-123"
  content_hash: stableHash(cardPayload),  // sorted keys, semantic fields only
  run_id: runId,
  source: "tcgdex",
  category: "core",
  title: `${name} (${setCode} #${collectorNumber})`,
  published_at: setReleaseDate or ingestedAt,
  ingested_at: new Date().toISOString(),
  tags: [category, ...types, ...subtypes],
  metadata: {
    // Full card payload
    abilities, attacks, hp, retreat, weaknesses, legal,
    rarity, regulationMark, stage, setCode, collectorNumber,
    searchTokens, imageUrl,
    // Source tracking
    tcgdex: { id, localId, setId },
    // URLs (moved from root)
    canonicalUrl: `https://api.tcgdex.net/v2/en/cards/${cardId}`,
  },
}
```

**Content hash stability:** Hash only semantic card fields (name, hp, attacks, abilities,
types, weaknesses, retreat, legal, stage, rarity, regulationMark) — NOT image URLs,
set metadata, or timestamps. Use sorted JSON serialization to avoid key-order instability.

## Unit State Machine

Units have three states with atomic transitions:

```
pending → processing → succeeded
                    → failed
```

- `pending → processing`: Atomic claim via Firestore transaction (compare-and-set).
  Only one worker wins. Losers return 200 (already claimed).
- `processing → succeeded`: After BigQuery write completes.
- `processing → failed`: On permanent error.

If a worker crashes mid-processing, the unit stays in `processing`. Cloud Tasks redelivers.
The claim transition must be idempotent — if already `processing` by same task, proceed.
If already terminal (`succeeded`/`failed`), return 200 immediately.

## Orchestrator Services

### DispatchOrchestrator

```typescript
interface DispatchOrchestrator {
  readonly dispatch: (
    source: string,
    params?: Record<string, unknown>
  ) => Effect<DispatchResult, SourceMutexError | UnknownSourceError | DiscoverError | TrackerError>;
}
```

**Flow (mutex-safe):**
1. `registry.get(source)` — resolve source
2. `tracker.startRunAtomic(source, params)` — atomically create run IF no active run exists.
   Returns the new run, or fails with `SourceMutexError` if one is already running.
   This eliminates the race window between check and create.
3. `tracker.getLastCompletedRun(source)` — get watermark for discovery
4. `source.discover({ lastRun, params })` — get work units
5. If empty → `tracker.markRunComplete(runId)` with zero units → return
6. `tracker.createUnits(runId, units)` → unit docs (status: "pending")
7. Persist discovery metadata on run (sets processed, count, etc.)
8. Enqueue to Cloud Tasks (track successes/failures)
9. `tracker.setTotalDispatched(runId, successCount)`
10. For enqueue failures: `tracker.transitionUnit(runId, unitId, { status: "failed", error })` for each
11. Check if all units are now terminal → if so, `markRunComplete()`

### WorkOrchestrator

```typescript
interface WorkOrchestrator {
  readonly work: (
    source: string,
    runId: string,
    unit: WorkUnit
  ) => Effect<WorkResult, TransientWorkError>;
}
```

**Flow (idempotent, Cloud Tasks safe):**
1. `registry.get(source)` — resolve source
2. `tracker.claimUnit(runId, unitId)` — atomic `pending → processing` transition.
   If already terminal → return `{ rowsWritten: 0, alreadyProcessed: true }` (200 to Cloud Tasks)
   If already processing (same delivery) → proceed
3. `source.work(unit, { runId, source })` → fetch + transform + BigQuery write
4. `tracker.transitionUnit(runId, unitId, { status: "succeeded", rowsWritten })` — atomic counter
5. Check if run complete → if so, `source.computeWatermark()` + `tracker.markRunComplete()`
6. On error: classify with `isTransientError()`
   - Transient → fail with TransientWorkError (handler returns 500, Cloud Tasks retries)
   - Permanent → `tracker.transitionUnit(runId, unitId, { status: "failed", error })`
     → check completion → return 200 to Cloud Tasks (stop retrying)

**Critical:** Cloud Tasks only stops retrying on 2xx. All permanent failures MUST return 200.

## Handler Changes

### POST /dispatch

```typescript
// Thin shell: parse request → call DispatchOrchestrator → format response
const DispatchBody = Schema.Struct({
  params: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  source: Schema.String,
});

// Status codes:
// 200 — all units dispatched
// 207 — partial failure (some enqueue errors)
// 409 — source mutex (run already active)
// 400 — unknown source or bad request
// 500 — total failure
```

### POST /work

```typescript
// Thin shell: parse request → call WorkOrchestrator → format response
const WorkBody = Schema.Struct({
  runId: Schema.String,
  source: Schema.String,
  unit: Schema.Struct({
    id: Schema.String,
    metadata: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  }),
});

// Status codes (Cloud Tasks perspective):
// 200 — processed successfully, permanently failed, or already processed (STOPS retry)
// 500 — transient error (Cloud Tasks RETRIES)
//
// The response body distinguishes outcomes:
// { status: "ok", rowsWritten: N }
// { status: "already_processed" }
// { status: "failed", permanent: true, error: "..." }
```

## Newsletter Adapter Update

The newsletter ingest pipeline needs updating to use the new schema:

```typescript
// Before: root-level fields
{ title, summary, score, views, comments, image_url, canonical_url, original_url }

// After: pack into metadata
{
  title,
  metadata: {
    summary, score, views, comments, imageUrl,
    canonicalUrl, originalUrl,
  }
}
```

The `toRawItemRow()` and `toNewsletterItem()` functions in `schema.ts` update accordingly.
The curate pipeline reads from `metadata` JSON fields via BigQuery's JSON functions.

## File Changes

### New Files

| File | Purpose |
|------|---------|
| `apps/ingest/src/sources/tcgdex-card-source.ts` | CardSource implementing Source interface |
| `apps/ingest/src/sources/registry.ts` | SourceRegistry Effect service |
| `apps/ingest/src/sources/index.ts` | Barrel export |
| `apps/ingest/src/orchestration/dispatch-orchestrator.ts` | DispatchOrchestrator service |
| `apps/ingest/src/orchestration/work-orchestrator.ts` | WorkOrchestrator service |
| `apps/ingest/src/orchestration/index.ts` | Barrel export |

### Modified Files

| File | Change |
|------|--------|
| `infra/ingest.ts` | Drop+recreate raw_items with new schema |
| `apps/ingest/src/bigquery/schema.ts` | Remove dropped columns, update RawItemRowSchema, update converters |
| `apps/ingest/src/handlers/dispatch.ts` | Replace hardcoded logic with DispatchOrchestrator call |
| `apps/ingest/src/handlers/work.ts` | Replace hardcoded logic with WorkOrchestrator call |
| `apps/ingest/src/server.ts` | Wire new layers into server |
| `apps/ingest/src/ingest-newsletter.ts` | Update toRawItemRow() for new schema |
| `apps/ingest/src/adapters/collect.ts` | Update adapter output if needed |
| `packages/ingest-framework/src/source.ts` | Add WorkError to Source.work return type |
| `packages/ingest-framework/src/index.ts` | Export new error types |

### Deleted Files

| File | Reason |
|------|--------|
| `apps/ingest/src/services/card-sync.ts` | Replaced by tcgdex-card-source.ts |

## Dependencies

No new packages. All required libraries already installed:
- `@google-cloud/bigquery` ✅
- `@google-cloud/tasks` ✅  
- `effect` ✅
- `@effect/platform` ✅

## Verification

### Happy Path (deployed)

```bash
# 1. Deploy infra (new BQ schema)
cd infra && pulumi up

# 2. Deploy ingest service to Cloud Run
# (standard deploy — Dockerfile already exists)

# 3. Dispatch with limit (1 set ≈ 50-100 cards)
curl -X POST $INGEST_SERVICE_URL/dispatch \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $(gcloud auth print-identity-token)" \
  -d '{"source": "tcgdex", "params": {"setLimit": 1}}'

# Expected: run created, units in Firestore, tasks enqueued to Cloud Tasks queue

# 4. Wait for Cloud Tasks to process (watch Firestore run doc)
# Run status should transition: running → completed/completed_with_errors

# 5. Verify BigQuery data
bq query --use_legacy_sql=false \
  'SELECT source_item_id, title, category, JSON_VALUE(metadata, "$.hp") as hp
   FROM pokedojo_ingest.raw_items WHERE source = "tcgdex" LIMIT 10'

# Expected: card rows with correct titles, category "core", metadata populated
```

### Failure Modes to Verify

- **Duplicate dispatch:** Two rapid POSTs → second gets 409
- **Duplicate delivery:** Same /work payload twice → second returns 200 "already_processed"
- **Transient failure:** Mock BigQuery timeout → returns 500, Cloud Tasks retries
- **Permanent failure:** Bad card ID → returns 200 with status "failed", unit marked failed
- **Partial enqueue failure:** Some Cloud Tasks fail → those units marked failed, run completes
- **Newsletter still works:** `pnpm ingest-newsletter --dry-run` passes with new schema

### BigQuery Dedup

All queries that need "latest card state" must use:
```sql
PARTITION BY source, source_item_id ORDER BY ingested_at DESC
```

## Cloud Tasks Configuration

```typescript
// Queue settings for card sync
{
  rateLimits: {
    maxDispatchesPerSecond: 10,       // TCGdex rate limit friendly
    maxConcurrentDispatches: 5,       // Limit parallel workers
  },
  retryConfig: {
    maxAttempts: 5,
    maxBackoff: { seconds: 300 },
    minBackoff: { seconds: 10 },
    maxDoublings: 4,
  },
  taskTtl: { seconds: 86400 },       // 24h max task lifetime
}
```

## Out of Scope

- Cloud Scheduler triggers (manual dispatch for now)
- Newsletter migration through orchestration (separate slice)
- BigQuery views/transforms for downstream consumers
- Firestore card sync removal (keep both paths until validated)
