# Adding an Ingest Source

## When to Use This Pattern

You need to crawl a new external site and store its data. **Do NOT save files to disk.** All ingested data goes to BigQuery via the dispatch/work pipeline.

## Architecture Recap

```
Cloud Scheduler → POST /dispatch {source}
  → source.discover() returns DispatchUnit[]
  → POST /work per unit
  → source.work(unit) writes to BigQuery via bqIngest.mergeItems()
```

## Steps to Add a New Source

### 1. Create the source file

`apps/ingest/src/sources/{name}-source.ts`

A source implements the `Source` interface from `@pokedojo/ingest-framework`:

```typescript
import type { Source, DiscoverContext, WorkContext, WatermarkContext } from "@pokedojo/ingest-framework/src/source.js";

export const makeMySource = (deps: {
  bqIngest: BigQueryIngest;
  browserScraper?: BrowserScraper; // only if site needs WAF bypass
}): Source => ({
  name: "my-source",

  discover: (ctx: DiscoverContext<unknown>) =>
    Effect.gen(function* () {
      // Fetch listing page, parse items, return units
      return units; // { id: string, metadata?: Record<string, unknown> }[]
    }),

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      // Fetch full content for this unit, write to BQ
      const row: RawItemRow = { /* ... */ };
      yield* deps.bqIngest.mergeItems([row], ["source_item_id", "source", "content_type"]);
      return { rowsWritten: 1 };
    }),

  computeWatermark: (ctx: WatermarkContext) =>
    Effect.succeed({ syncedAt: new Date().toISOString() }),
});
```

### 2. Register the source

In `apps/ingest/src/main.ts`, add it to the source registry:

```typescript
const sources = makeSourceRegistry({
  // ... existing sources
  "my-source": makeMySource({ bqIngest, browserScraper }),
});
```

### 3. Add a Cloud Scheduler job

In `infra/ingest.ts`, add a scheduler job:

```typescript
new gcp.cloudscheduler.Job("pokedojo-my-source-daily", {
  schedule: "0 6 * * *", // daily at 6am UTC
  httpTarget: {
    uri: `${serviceUrl}/dispatch`,
    body: btoa(JSON.stringify({ source: "my-source" })),
    httpMethod: "POST",
    headers: { "Content-Type": "application/json" },
  },
});
```

### 4. Write a test

`apps/ingest/src/sources/{name}-source.test.ts`

Test `discover()` with mocked HTML responses and `work()` with a mocked BQ writer.

### 5. Update docs

Add the source to the table in `docs/agents/data-sources.md` under "Registered Sources".

## Key Decisions

### BQ Schema (`RawItemRow`)

| Field | Description |
|-------|-------------|
| `source` | Logical source name (e.g. `"pokemon-com"`, `"reddit"`) |
| `source_item_id` | Unique ID within the source (used for dedup via MERGE) |
| `category` | Content classification: `strategy`, `news`, `meta-analysis`, `tournament-results`, etc. |
| `content_type` | MIME-like: `article`, `decklist`, `card`, `video`, `post` |
| `title` | Human-readable title |
| `content` | Full content body (JSON or text) |
| `metadata` | JSON blob of source-specific fields |
| `published_at` | Original publication date (ISO 8601) |
| `ingested_at` | When we ingested it |

### Browser vs Native Fetch

- **Native fetch** — Use when the site returns HTML/JSON without WAF challenges (Limitless, TCGDex, YouTube API)
- **BrowserScraper** — Use when the site has Imperva/Cloudflare/bot detection (Pokemon.com, Reddit, Twitter, PokéBeach)

`BrowserScraper` uses `playwright-extra` + stealth plugin in headless mode. It runs on Cloud Run with no display server.

### Content Filtering

Use `isOnTopic(title)` from `src/content-filter.ts` to skip off-topic content before writing to BQ.

### Watermarks

Watermarks track what's already been processed across runs. Store processed IDs or timestamps so `discover()` can skip already-ingested items.

## Example: Minimal Source (native fetch)

```typescript
export const makeSixPrizesSource = (deps: { bqIngest: BigQueryIngest }): Source => ({
  name: "sixprizes",

  discover: () =>
    Effect.tryPromise({
      try: () => fetch("https://sixprizes.com/feed/").then(r => r.text()),
      catch: (e) => new DiscoverError({ source: "sixprizes", message: String(e) }),
    }).pipe(
      Effect.map((xml) => parseRssFeed(xml).map(item => ({ id: item.slug, metadata: item }))),
    ),

  work: (unit, ctx) =>
    Effect.gen(function* () {
      const meta = unit.metadata as Record<string, unknown>;
      yield* deps.bqIngest.mergeItems([{
        source: "sixprizes",
        source_item_id: unit.id,
        category: "strategy",
        content_type: "article",
        title: String(meta.title),
        content: String(meta.content),
        ingested_at: new Date().toISOString(),
        published_at: String(meta.publishedAt),
        metadata: meta,
        row_id: `sixprizes:${unit.id}:${ctx.runId}`,
        run_id: ctx.runId,
        content_hash: stableContentHash(meta),
        tags: ["strategy"],
      }], ["source_item_id", "source", "content_type"]);
      return { rowsWritten: 1 };
    }),

  computeWatermark: () => Effect.succeed({ syncedAt: new Date().toISOString() }),
});
```

## Anti-Patterns

| ❌ Don't | ✅ Do |
|----------|-------|
| Save HTML/text to `data/` directory | Write to BQ via `bqIngest.mergeItems()` |
| Use `web_fetch` or `fetch:url` for production data | Use BrowserScraper or native fetch in a Source |
| Skip the discover/work split | Keep discovery cheap, work per-unit |
| Hardcode URLs in work() | Pass them via unit metadata from discover() |
| Forget content filtering | Use `isOnTopic()` to skip irrelevant content |
