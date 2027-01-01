# Ingest Architecture

## System Overview

The ingest system (`apps/ingest`) is a Cloud Run service that crawls external
data sources and writes structured items to BigQuery + Firestore. It runs on
a dispatch/work pattern orchestrated by Cloud Scheduler.

```
Cloud Scheduler → POST /dispatch {source} → Discover units → POST /work per unit → BigQuery/Firestore
```

**Runtime:** Cloud Run (production), localhost:8080 (local dev)
**GCP Project:** `pokemon-496719`, region `us-central1`

---

## Data Destinations

### BigQuery: `pokedojo_ingest.raw_items`

The primary data lake. Append-only: ALL sources write via `BigQueryIngest.appendItems()`
(Storage Write API) and ALL reads go through `latestRawItems` / `readLatestRawItems`,
which keep the newest row per identity. A daily `POST /compact` deletes superseded
rows. Enforced by `ingest/raw-items-access`; see ADR 0011.
Partitioned by `ingested_at` (DAY), clustered on `source, category`.

| Column | Description |
|--------|-------------|
| `source` | Logical source name (see table below) |
| `source_item_id` | Identity key, with `source` + `content_type` — newest `ingested_at` wins |
| `category` | Content classification (meta-analysis, news, strategy, etc.) |
| `content_type` | MIME-like type (article, decklist, card, video, etc.) |
| `title` | Human-readable title |
| `tags` | Repeated string tags |
| `metadata` | JSON blob of source-specific fields (body, `source_url`, …) |
| `content_hash` | Hash of the content; second tie-breaker after `ingested_at` |
| `published_at` | Source publish time, if known |
| `ingested_at` | Append time; partition column and the "newest wins" key |
| `run_id` | Run that appended the row (provenance, never identity) |
| `row_id` | Stable `source:source_item_id` label (not the dedupe key; never run-scoped) |

### Firestore Collections (written by specific sources/transforms)

| Collection | Populated By | Purpose |
|---|---|---|
| `cards` | tcgdex-card-source | Full card database from TCGDex |
| `sets` | tcgdex-card-source | TCG set metadata |
| `tournaments` | pokedata.ovh (legacy sync) | Community tournament list — NOT official events |
| `standings` | limitless-tournament-source | Official tournament standings |
| `scenarios` | decision-trainer transform | Interactive training scenarios |
| `videos` | youtube-vod-source | VOD metadata + tournament ID mapping |
| `ingest_runs` | ingest-framework | Run lifecycle tracking (mutex, completion) |
| `pipeline_intermediates` | decision-trainer transform | Multi-pass intermediate results |
| `transformer_runs` | decision-trainer transform | Transform pipeline run tracking |
| `glossary` | manual/seed | TCG term definitions |
| `newsletter_editions` | newsletter pipeline | Curated newsletter content |

### IMPORTANT: Tournament Data Split

- **Official Play! Pokémon events** (Regionals, ICs, Worlds, Specials) → BigQuery as `source='limitless', category='tournament-results'` and `category='meta-analysis'` (decklists)
- **Community tournaments** (online, locals) → Firestore `tournaments` collection (from pokedata.ovh, legacy)
- These are COMPLETELY SEPARATE systems. The Firestore `tournaments` collection is NOT the source of official event data.

---

## Sources

### Source → Scheduler → BQ Source Name Mapping

| Source ID (code) | Scheduler Job | BQ `source` | State | What It Crawls |
|---|---|---|---|---|
| `limitless-tournaments` | pokedojo-tournament-sync-daily | `limitless` | ENABLED | Official tournament metadata from limitlesstcg.com |
| `limitless-decklists` | pokedojo-decklist-sync-daily | `limitless` | ENABLED | Decklists from official events (last 3 months) |
| `limitless-meta` | pokedojo-limitless-meta-weekly | `limitless` | ENABLED | Meta game analysis/archetype stats |
| `limitless-matchups` | pokedojo-limitless-matchups-daily | `limitless` | ENABLED | Per-archetype matchup win rates from the /decks index |
| `tcgdex` | pokedojo-card-sync-daily | `tcgdex` | ENABLED | Full card database (TCGDex API → BQ + Firestore) |
| `youtube-vods` | pokedojo-youtube-vods-daily | `youtube` | ENABLED | Tournament VOD videos from tracked channels |
| `youtube-community` | pokedojo-youtube-community-daily | `youtube` | ENABLED | Community posts from tracked YouTube channels |
| `decision-trainer` | pokedojo-decision-trainer-daily | N/A | ENABLED | Transform pipeline (BQ → Firestore scenarios) |
| `twitter` | pokedojo-twitter-daily | `twitter` | PAUSED | Pokémon TCG Twitter/X posts |
| `pokemon-news` | pokedojo-pokemon-news-daily | `pokemon-com` | ENABLED | pokemon.com news articles |
| `reddit-posts` | pokedojo-reddit-posts-daily | `reddit` | r/PTCG subreddit posts |
| `pokebeach-articles` | pokedojo-pokebeach-articles-daily | `pokebeach` | ENABLED | PokeBeach.com articles |

### Browser-Based Sources

Sources that scrape WAF-protected sites use `BrowserScraper` (playwright-extra + stealth
plugin in headless mode). This runs on Cloud Run with no display server or Xvfb.

Cookie context files are stored in GCS (`BROWSER_CONTEXT_BUCKET` env var) and
downloaded at runtime. Initial cookie capture must be done locally once:

```bash
pnpm --filter @pokedojo/ingest context:capture pokemon
pnpm --filter @pokedojo/ingest context:capture reddit
pnpm --filter @pokedojo/ingest context:capture pokebeach
pnpm --filter @pokedojo/ingest context:capture twitter
```

---

## Limitless Sources Detail

The `limitless-*` sources ONLY crawl official Play! Pokémon events:

```typescript
const OFFICIAL_EVENT_TYPES = "regional,international,worlds,special";
const OFFICIAL_TOURNAMENTS_URL =
  `${OFFICIAL_BASE}/tournaments?type=${encodeURIComponent(OFFICIAL_EVENT_TYPES)}&format=standard&time=3months`;
```

- `limitless-tournaments`: Discovers tournaments, writes standings + metadata
- `limitless-decklists`: For each tournament, scrapes all published decklists
- `limitless-meta`: Weekly archetype meta snapshot
- `limitless-matchups`: Daily per-archetype matchup tables (archetypes from the /decks index)

All of them write to BQ with `source='limitless'` but different `category` values:
- `tournament-results` — tournament standings/results
- `meta-analysis` — individual decklists, meta snapshots, and matchup baselines

---

## Dispatch/Work Architecture

### Endpoints

| Endpoint | Purpose |
|---|---|
| `POST /dispatch` | Starts a run: discovers units, dispatches work |
| `POST /work` | Processes a single unit |
| `GET /health` | Health check |

### Run Lifecycle

```
1. POST /dispatch {source}
2. startRunAtomic(source) → creates ingest_runs doc (status: "dispatching")
   - If existing "dispatching" doc found: check TTL (2 min)
   - If expired: mark failed, create new run
   - If active: return 429 + Retry-After: 120
3. source.discover() → returns DispatchUnit[]
4. setTotalDispatched(runId, units.length)  ← SET BEFORE dispatching
5. dispatcher.dispatch(units) → POST /work for each unit (routed to per-website queue)
6. markRunDispatched(runId) → transitions status to "dispatched" (releases mutex)
7. Each /work call: source.process(unit) → BigQuery write
8. transitionUnit(runId, "completed"|"failed") → bumps lastActivity, checks completion
9. When (processed + failed) >= totalDispatched → markRunComplete()
```

### Crash Recovery

- **Effect.onError** wraps the dispatch body after `startRunAtomic`
- If the fiber crashes or is interrupted after run creation, the run is automatically
  marked as `failed` with error "Dispatch fiber crashed before completion"
- Prevents orphaned mutex locks that previously required manual intervention

### Mutex / Run Lock

- **One active dispatch per source** — enforced by Firestore doc with `status: "dispatching"`
- **TTL: 2 minutes** — dispatch-phase only (not execution)
- **Status lifecycle**: `dispatching` → `dispatched` → `completed`/`completed_with_errors`/`failed`
- The mutex only blocks concurrent *dispatches* — once a run transitions to "dispatched",
  work can execute freely without blocking the next dispatch cycle
- **Conflict response**: 429 + `Retry-After: 120` (Cloud Scheduler retries with 60s-300s backoff)

### Per-Website Queues

Each upstream website gets its own Cloud Tasks queue to prevent cross-source starvation:

| Queue | Sources | Rate |
|---|---|---|
| `pokedojo-ingest-tcgdex` | tcgdex-cards, tcgdex-sets | 2 concurrent, 1/sec |
| `pokedojo-ingest-limitless` | limitless-tournaments, limitless-decklists, limitless-meta, limitless-matchups | 20 concurrent, 2/sec |
| `pokedojo-ingest-youtube` | youtube-vods, youtube-community | 3 concurrent, 2/sec |
| `pokedojo-ingest-pokebeach` | pokebeach-articles | 2 concurrent, 1/sec |
| `pokedojo-ingest-reddit` | reddit-posts | 2 concurrent, 1/sec |
| `pokedojo-ingest-browser` | twitter-pokemon, pokemon-com-news, pokemon-com-rules | 2 concurrent, 1/sec |

Rate limits are per-website throttles to avoid triggering WAF/rate-limits on the target site.
A slow source (e.g., tcgdex with 500 items) no longer blocks other sources from executing.

### Local vs Cloud Dispatch

- **Cloud (production)**: Cloud Tasks dispatches units to per-website queues as separate HTTP requests
- **Local**: `makeLocalDispatcher` processes units synchronously via HTTP to localhost

**Critical ordering**: `setTotalDispatched` MUST be called BEFORE dispatch begins.
In local mode, units process inline — if total isn't set first, the completion
check (`totalDispatched > 0`) will never trigger.

---

## Decision Trainer Transform

**File:** `apps/ingest/src/transform/decision-trainer/pipeline.ts`

```
BigQuery (raw_items where content_type='vod_transcript') → Pass 1 → Pass 2 → Pass 3 → Firestore (scenarios)
```

### Passes

1. **Extraction:** Raw transcript → structured turns with actions
2. **Annotation:** Adds strategic analysis, sequencing audit, key decision points
3. **Pro-Replay:** Generates interactive replay scenarios with board state snapshots

### Context Service

Before passes run, resolves:
- Player names (from YouTube title)
- Tournament ID (from Firestore `videos`)
- Decklists (from Firestore by tournamentId + player)
- Card metadata (HP, attacks, abilities)
- Creates Vertex AI context cache shared across all passes

---

## Key Files

| File | Purpose |
|---|---|
| `apps/ingest/src/handlers/dispatch.ts` | HTTP handler for /dispatch |
| `apps/ingest/src/handlers/work.ts` | HTTP handler for /work |
| `apps/ingest/src/orchestration/dispatch-orchestrator.ts` | Orchestrates discovery + dispatch |
| `apps/ingest/src/orchestration/work-orchestrator.ts` | Orchestrates unit processing + completion |
| `apps/ingest/src/sources/registry.ts` | Source registry (DI via Effect Layer) |
| `apps/ingest/src/sources/*.ts` | Individual source implementations |
| `apps/ingest/src/bigquery/ingest.ts` | Append-only Storage Write API writer |
| `packages/ingest-framework/src/raw-items.ts` | The only module naming the table: dedupe read builder, compaction SQL. Re-exported by `apps/ingest/src/bigquery/raw-items.ts` for app and ADR path compatibility. |
| `apps/ingest/src/bigquery/compact.ts` | Daily compaction (`POST /compact`) |
| `apps/ingest/src/services/dispatcher.ts` | Cloud Tasks / local dispatcher |
| `packages/ingest-framework/src/run-tracker.ts` | Run lifecycle, mutex, TTL |
| `packages/ingest-framework/src/types.ts` | IngestRun, DispatchUnit types |
| `packages/ingest-framework/src/source.ts` | Source interface (discover + process) |

---

## BQ Content Categories

| Category | What It Contains |
|---|---|
| `meta-analysis` | Decklists, archetype analysis, meta snapshots |
| `tournament-results` | Official tournament standings and results |
| `news` | News articles (pokemon.com, PokeBeach) |
| `strategy` | Strategy content (articles, videos, Reddit posts) |
| `set-reveal` | New card reveals and set announcements |
| `rules-update` | Rule changes and errata |
| `event-announcement` | Upcoming event announcements |
| `community` | Community discussion (Reddit, Twitter, YouTube) |
| `video` | YouTube VOD metadata |
| `core` | Reference data (TCGDex card data) |

## Card-function indexer

`POST /transform/card-function-indexer` (Cloud Scheduler `pokedojo-card-function-indexer-daily`, 09:00 UTC, after card-normalizer) is **not** a `Pipeline` — it reads Firestore, not BigQuery. For the requested `ruleset` (default `standard`; `format` remains a compatibility alias) it:

1. lists legal cards via `RULESET_RULES[ruleset]` + `isLegalPrinting`,
2. diffs against `card_functions` ids and the ruleset's embedding blob (`computeIndexerPlan`),
3. classifies gaps via `CardFunctionClassifier.classify` (8-wide) and embeds gaps via Vertex `embedBatch` (128/batch) → `EmbeddingStore.append`,
4. writes `indexer_reports/{ruleset}` (`IndexerReport`: counts, failures, low-confidence total).

Rotated-out cards are never deleted from `card_functions` or the blob. Force a full re-run of classification with `pnpm ops cards --reclassify-functions --ruleset standard`. Read the report with `pnpm ops status`. Code: `apps/ingest/src/indexer/card-function-indexer.ts`, handler `apps/ingest/src/handlers/card-function-indexer.ts`.
