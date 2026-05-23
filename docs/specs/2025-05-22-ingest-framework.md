# Technical Spec: Ingest Framework & TCGdex Card Sync

**Date:** 2025-05-22
**Status:** Approved
**Scope:** `packages/ingest-framework` (new), `apps/ingest` (adapter), Firestore schema

---

## 1. Problem

We need a reusable ingest pipeline that supports multiple data sources (TCGdex, Reddit, YouTube, blogs) with shared primitives for scheduling, fan-out, run tracking, and change detection. The TCGdex card sync is the first adapter proving the framework.

## 2. Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Orchestration | Cloud Tasks fan-out | Coordinator enqueues short-lived tasks per work unit. Automatic retries, rate limiting via queue config. |
| Worker topology | Single Cloud Run service, route-based dispatch | All sources share Firestore client, run-tracking, Effect primitives. Split later if needed. |
| Run tracking | Firestore `ingest_runs` collection | Queryable from web app for admin dashboard. |
| Card data model | Full mirror of TCGdex data | Need attacks, abilities, weaknesses for decision validators and synergy analysis. |
| Doc ID format | `{liveSetCode}-{collectorNumber}` (e.g., `SSP-76`) | Matches what users see in decklists. Source IDs stored in `sources` subobject. |
| searchTokens | Name words + set name words + category + types + subtypes | Covers card search use case via `array-contains`. |
| Change detection | Compare card counts per set | Short-circuits unchanged sets. Most daily runs will no-op. |
| Schedule | Daily | With change detection, negligible cost on no-change days. |
| Framework location | `packages/ingest-framework` | Reusable across apps/ingest and future workers. |
| Infra deployment | Separate PR after logic ships | Validate pipeline locally first, add Pulumi infra after. |

## 3. Architecture

```
Cloud Scheduler (daily)
  → Cloud Run Job (coordinator)
    → discover(): compare TCGdex set counts vs Firestore
    → enqueue Cloud Tasks for changed sets
      → Cloud Run Service (worker)
        → POST /ingest/tcgdex-cards { setCode, tcgdexSetId }
        → fetch(): get all cards for set from TCGdex
        → transform(): normalize to CardDoc schema
        → load(): batch write to Firestore
        → update ingest_runs
```

## 4. Framework Interface (`packages/ingest-framework`)

```typescript
interface IngestSource<TConfig, TInput> {
  name: string;
  config: TConfig;
  discover(ctx: RunContext): Effect<Stream<WorkUnit>, DiscoverError, R>;
  fetch(unit: WorkUnit): Effect<TInput[], FetchError, R>;
  transform(item: TInput): Effect<OutputItem[], TransformError>;
  shouldProcess?(unit: WorkUnit): Effect<boolean, never, R>;
}

interface WorkUnit {
  id: string;          // unique within this source (e.g., set code)
  metadata: unknown;   // source-specific context
}

interface OutputItem {
  collection: string;  // Firestore collection target
  docId: string;       // document ID
  data: Record<string, unknown>;
}

interface RunContext {
  lastRun: IngestRun | null;
  budget: { remaining: number };
}

interface IngestRun {
  id: string;
  source: string;
  status: "running" | "completed" | "failed";
  startedAt: Timestamp;
  completedAt?: Timestamp;
  itemsProcessed: number;
  itemsFailed: number;
  errors: string[];
  cursor?: unknown;    // for resumable sources
}
```

### Shared Primitives

- **RunTracker** — Effect service. Creates/updates `ingest_runs` docs. Provides `RunContext` to sources.
- **BatchLoader** — Effect service. Batch writes `OutputItem[]` to Firestore (500-doc batches). Handles partial failures.
- **IngestRunner** — Orchestrates: create run → discover → shouldProcess filter → fetch → transform → load → complete run.

### Error Types

```typescript
class DiscoverError extends Data.TaggedError("DiscoverError") { ... }
class FetchError extends Data.TaggedError("FetchError") { ... }
class TransformError extends Data.TaggedError("TransformError") { ... }
class LoadError extends Data.TaggedError("LoadError") { ... }
```

## 5. Firestore Schema

### Collection: `cards`

```typescript
interface CardDoc {
  // Our canonical fields
  name: string;
  category: "energy" | "pokemon" | "trainer";
  setCode: string;             // TCG Live code (SSP, TEF, etc.)
  setName: string;             // "Surging Sparks"
  localId: number;             // collector number
  regulationMark?: string;
  legal: { standard: boolean; expanded: boolean };
  searchTokens: string[];      // for array-contains queries

  // Full card data
  hp?: number;
  types?: string[];
  subtypes?: string[];         // ex, VMAX, Stage 2, etc.
  attacks?: Attack[];
  abilities?: Ability[];
  weaknesses?: Weakness[];
  resistances?: Resistance[];
  retreatCost?: number;
  imageUrl?: string;

  // Source tracking
  sources: {
    tcgdex: {
      id: string;              // "sv08-076"
      lastSyncedAt: Timestamp;
    };
  };

  // Metadata
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

### Collection: `sets`

```typescript
interface SetDoc {
  name: string;                // "Surging Sparks"
  liveCode: string;            // "SSP"
  cardCount: number;
  releaseDate?: string;
  era: string;                 // "sv", "swsh", "sm", "xy", "bw"
  legal: { standard: boolean; expanded: boolean };
  sources: {
    tcgdex: { id: string; lastSyncedAt: Timestamp };
  };
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

### Collection: `ingest_runs`

```typescript
interface IngestRunDoc {
  source: string;              // "tcgdex-cards"
  status: "running" | "completed" | "failed";
  startedAt: Timestamp;
  completedAt?: Timestamp;
  itemsProcessed: number;
  itemsFailed: number;
  errors: string[];            // first N error messages
  metadata?: Record<string, unknown>;  // source-specific (e.g., sets processed)
}
```

## 6. TCGdex Card Sync Adapter

```typescript
const TcgdexCardSync: IngestSource<TcgdexConfig, TcgdexCard> = {
  name: "tcgdex-cards",
  config: { baseUrl: "https://api.tcgdex.net/v2/en" },

  discover(ctx) {
    // 1. Fetch all sets from TCGdex
    // 2. Fetch stored set card counts from Firestore
    // 3. Emit WorkUnit for each set where counts differ or set is new
  },

  shouldProcess(unit) {
    // Already handled by discover's count comparison
    return Effect.succeed(true);
  },

  fetch(unit) {
    // Fetch all cards for one set: GET /v2/en/sets/{setId}
    // Returns full card objects in the set's cards array
  },

  transform(tcgdexCard) {
    // Map TcgdexCard → OutputItem targeting "cards" collection
    // Generate searchTokens
    // Map TCGdex set ID back to live code using reverse mapping
  },
};
```

## 7. searchTokens Generation

```typescript
function generateSearchTokens(card: TcgdexCard, setName: string): string[] {
  const tokens: string[] = [];
  // Card name words (lowercased)
  tokens.push(...card.name.toLowerCase().split(/\s+/));
  // Set name words (lowercased)
  tokens.push(...setName.toLowerCase().split(/\s+/));
  // Category
  tokens.push(card.category.toLowerCase());
  // Types
  if (card.types) tokens.push(...card.types.map(t => t.toLowerCase()));
  // Subtypes
  if (card.stage) tokens.push(card.stage.toLowerCase());
  if (card.suffix) tokens.push(card.suffix.toLowerCase()); // "ex", "V", etc.
  return [...new Set(tokens)]; // deduplicate
}
```

## 8. Reverse Set Mapping

The framework needs a `TCGDEX_TO_LIVE` reverse map (opposite of the deck checker's `LIVE_TO_TCGDEX`). This should be a shared constant in `packages/ingest-framework` that both the deck checker and sync job can import.

## 9. Risks & Mitigations

| Risk | Mitigation |
|------|-----------|
| TCGdex API down/slow | 5s timeout per request, retry with backoff (3 attempts), mark set as failed in run log |
| Rate limiting TCGdex | Cloud Tasks `maxDispatchesPerSecond: 2` in prod; Effect concurrency limit of 5 for CLI |
| Partial sync failure | Per-item error tracking, run marked "completed" with `itemsFailed > 0` (not "failed") |
| Schema changes from TCGdex | `@effect/schema` decode with `onExcessProperty: "ignore"` — new fields pass through |
| Set code collisions | Log warning if doc ID already exists with different source data |

## 10. Out of Scope (Future)

- Pulumi infra (Cloud Scheduler, Cloud Tasks queue, Cloud Run service) — separate PR
- Reddit/YouTube/Blog adapters — separate specs per source
- Admin UI for viewing ingest runs
- Card search API route (depends on this data being populated)
