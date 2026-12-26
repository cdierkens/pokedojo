---
title: Resolve remaining zero-output ingest sources
status: superseded
date: 2026-12-25
---

# Resolve remaining zero-output ingest sources

## Ticket

- Issue: [#594](https://github.com/cdierkens/pokedojo/issues/594) "fix(ingest): resolve remaining zero-output sources".
- Worktree: branch `fix/zero-output-sources` at `.worktrees/fix-zero-output-sources`.
- Problem: `pnpm ops status` reports four zero-output sources (`limitless-decklists`, `limitless-tournaments`, `pokegym-articles`, `twitter`). Triage on 2026-12-25 found:
  - `limitless-decklists` misses late-added official decklists because its watermark stores tournament ids and `createWatermarkedSource` drops any previously processed tournament id. Live Limitless pages currently hold roughly 346 more official decklists across tournaments 578 to 587 than BigQuery has (for example 584: 247 live vs 177 stored; 587: 390 vs 368). Every current tournament is watermarked, so discovery reports zero output while decklists are missing.
  - `limitless-tournaments` has no new official standard event since 2026-12-03 Las Vegas (ingested 2026-12-22). All current listing ids 574 and 578 to 587 are stored. Its daily-required output window flags normal gaps between events.
  - `pokegym-articles` has a dormant RSS feed (last build 2026-11-06, newest item 2026-10-23). All 10 items are ingested. Its daily-required output window flags a sparse publisher.
  - `twitter` is blocked by a banned X account. The daily scheduler still runs and completes with zero output; last output was 2026-10-29.
  - `rss-feeds` currently has no un-ingested items and is healthy on the weekly output window. It has a separate defect: unit ids hash 25-item slices, so a new item at the top shifts every slice and re-ingests the whole feed (the 2026-12-22 run wrote 305 Meta Pod rows).
- Intended outcome: late Limitless decklists are ingested incrementally; RSS feeds stop re-ingesting unchanged items; health policies match real cadence; Twitter is paused and untracked until a new account exists; missing official decklists are backfilled in production after deploy.
- Done criteria:
  - Decklist discovery compares live deck ids with existing BigQuery `limitless` / `deck_list` identities, emits only tournaments with new decklists, keeps one batched append per tournament, and fails closed with `DiscoverError` when the lookup fails.
  - RSS discovery compares feed item ids with existing BigQuery `rss` identities, emits only new items, preserves 25-item append batching, and fails closed with `DiscoverError` when the lookup fails.
  - `limitless-tournaments` uses `DAILY_WEEKLY_OUTPUT`; `pokegym-articles` uses `DAILY_QUIET`; both are pinned by tests.
  - `twitter` is removed from tracked health sources (count 17 to 16) and its Cloud Scheduler job is paused in Pulumi; source code remains registered for a future account.
  - `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; a fresh review passes; production QA verifies paused Twitter, zero RSS re-ingest, and backfilled official decklists.

## Scope and non-goals

In scope:

- Add existing-identity lookup helpers for Limitless official decklists and RSS items using `readLatestRawItems`, with fail-closed `DiscoverError` mapping.
- Inject those lookups into `makeLimitlessDecklistSource` and `makeRssFeedsSource`, wire them in `apps/ingest/src/main.ts`, and add tests.
- Change Limitless decklist discovery to emit only new decks per tournament with a stable batch unit id, preserving one batched `appendItems` per tournament in `work()`.
- Change RSS discovery to filter out existing items and chunk only new items, preserving one batched append per chunk in `work()`.
- Update `INGEST_SOURCE_HEALTH_CONFIG` and affected tests for `limitless-tournaments`, `pokegym-articles`, and `twitter`.
- Pause the Twitter Cloud Scheduler job in `infra/ingest.ts` and set its showcase catalog entry untracked.
- Backfill official Limitless decklists in production after deploy.

Non-goals:

- Changing `work()` row shapes, `row_id`, `ingested_at`, BigQuery schema, or existing data rows.
- Changing `limitless-tournaments`, `limitless-meta`, `limitless-matchups`, PokéGym, or Twitter discovery/work logic.
- Creating a new X account, browser context, or capture flow.
- Adding new event types, formats, or source registrations.
- Removing the Twitter source implementation or its queue mapping.
- Backfilling or repairing any other source.

## Behavior and systems model

### Limitless decklists

- **Existing identity lookup:** exported import-safe `loadExistingLimitlessDeckIds(client)` calls `readLatestRawItems` with `slice: { contentTypes: ["deck_list"], sources: ["limitless"] }`, outer `where: ["JSON_VALUE(metadata, '$.platform') = 'official'"]`, and `limit: 100_000`. It maps latest `source_item_id` values to a `ReadonlySet<string>` and maps read/decode failures to `DiscoverError` with `source: "limitless-decklists"`.
- **Discovery dependency:** `makeLimitlessDecklistSource` requires `existingDeckIds: () => Effect.Effect<ReadonlySet<string>, DiscoverError>`. `main.ts` passes `() => loadExistingLimitlessDeckIds(bqClient)` using the existing BigQuery client stack.
- **Discovery behavior:** fetch the tournament listing and standings as today. For each tournament, dedupe players by `deck_id` as today, then keep only players whose `deck_id` is not in the existing identity set. Skip tournaments with zero new players. For tournaments with new players, emit one work unit carrying only the new players.
- **Unit identity:** unit id is `${tournament.id}:${sha256(sorted new deck ids joined by "|").slice(0, 16)}`. The same new deck set produces the same unit id; a late-added deck produces a new id. Old tournament-id watermark entries (`"550"`, etc.) are inert.
- **Tournament metadata id:** each emitted unit's metadata includes `tournament_id: tournament.id`. `readTournamentMetadata` in `work()` prefers `metadata.tournament_id` when present and falls back to `unit.id` for legacy units, so new decklist rows keep the real tournament id (for example `"550"`) even when the unit id carries the new-deck hash.
- **Failure paths:** existing-identity lookup failure returns `DiscoverError` before scraping tournament pages, so zero units are emitted and nothing is fetched. A standings fetch failure remains skipped as today. A work failure after partial success writes the successful rows, fails the unit, and the next run re-emits only the still-missing deck ids because the written ids are now existing identities.
- **Work path:** row shape, identity, and batching are unchanged. It fetches the unit's players concurrently, writes all successful deck rows in one `appendItems` call, and fails if any deck fetch failed. The unit metadata still carries full tournament metadata and `players` containing only new decks; `readTournamentMetadata` now resolves `tournament_id` from metadata before falling back to `unit.id` so hashed unit ids do not leak into rows.

### RSS feeds

- **Existing identity lookup:** exported import-safe `loadExistingRssItemIds(client)` calls `readLatestRawItems` with `slice: { contentTypes: ["article", "podcast"], sources: ["rss"] }` and `limit: 100_000`. It maps latest `source_item_id` values to a `ReadonlySet<string>` and maps read/decode failures to `DiscoverError` with `source: "rss-feeds"`.
- **Discovery dependency:** `makeRssFeedsSource` requires `existingItemIds: () => Effect.Effect<ReadonlySet<string>, DiscoverError>`. `main.ts` passes `() => loadExistingRssItemIds(bqClient)`.
- **Discovery behavior:** load existing identities before fetching feeds. Fetch and parse feeds as today, build candidates, filter out candidates whose `itemId` is in the existing set, then chunk only remaining new candidates into batches of 25. Unit id stays `hashUnitId(new item ids joined by "|")`; because old items are filtered out first, adding one new item does not shift or change any old batch id.
- **Failure paths:** lookup failure fails discovery closed with `DiscoverError` and zero units. Individual feed fetch failures remain skipped with a warning as today. `work()` remains unchanged and accepts both new chunk units and legacy multi-item chunk units.
- **Watermark behavior:** old chunk-hash watermark ids remain inert. After deploy, existing feed items are filtered by BigQuery identity, so the source discovers zero old items and does not re-ingest feed history. Future new items form new chunk units and are watermarked normally.

### Health and Twitter

- **Health mapping:** `limitless-tournaments` changes from `DAILY_REQUIRED` to `DAILY_WEEKLY_OUTPUT`; `pokegym-articles` changes from `DAILY_REQUIRED` to `DAILY_QUIET`. `DAILY_WEEKLY_OUTPUT` still reports `zero-output` after 14 consecutive zero daily runs or when latest output is older than 14 days (`ingest-health.ts:24-36,81-82`); the 19-day event-to-output span observed on the Dec 3 event means an off-season gap over 14 days will still alert. The human accepted this residual when confirming the weekly window on 2026-12-25. `twitter` is removed from `INGEST_SOURCE_HEALTH_CONFIG`, so `TRACKED_INGEST_SOURCES` drops from 17 to 16 and status no longer evaluates or displays Twitter. `getSourceHealthConfig("twitter")` falls back to `DAILY_REQUIRED` if manually triggered.
- **Scheduler pause:** `pokedojo-twitter-daily` in `infra/ingest.ts` gets `paused: true`; its description notes the paused state until a new X account exists.
- **Catalog and current-state docs:** the showcase `SOURCE_CATALOG` Twitter entry remains present with `tracked: false`; `apps/web/app/features/showcase/demo-artifacts.test.ts` updates its tracked count from 17 to 16 and `apps/web/app/features/showcase/demo-artifacts.ts:197` updates the trigger-all note to 16 health-tracked sources (2 untracked). `docs/agents/data-sources.md:94` and `agent-patterns/ingest-architecture.md:81` change Twitter's status from `ENABLED` to `PAUSED` so current-state docs match the scheduler.
- **Tests:** classification tests that used `twitter` or `pokegym-articles` as generic `DAILY_REQUIRED` fixtures move to an always-required source (for example `pokebeach-articles` or `tcgplayer-articles`). Status count/list assertions expect 16 sources without `twitter`. Catalog tests expect 18 entries with 16 tracked. Add assertions that `pokegym-articles` reports `quiet` and `limitless-tournaments` uses the weekly zero-output threshold.

## Approach and tradeoffs

Chosen approach: compare discovery candidates against latest BigQuery identities through injected lookup functions, mirroring the approved YouTube VOD fix. This directly prevents re-ingesting existing data and supports late additions without relying on watermark evolution. Keep existing batched work paths and stable row identities.

Main tradeoffs:

- Each discovery run reads latest BigQuery identity rows for the source. Limitless official decklists are roughly 3k rows today (the query slices `limitless` / `deck_list` and filters official in the outer WHERE); RSS is about 559 rows. The 100k limits leave ample headroom.
- Limitless unit ids change from plain tournament ids to tournament id plus new-deck hash. Old watermark entries are inert; BigQuery existing identities prevent duplicate work.
- RSS discovery still reads full feeds and chunks new items, so upstream feed fetches are unchanged. Existing-item filtering prevents the current whole-feed rewrite when one new item arrives.
- Pausing Twitter in infra leaves the source code and queue mapping in place, so reactivation after a new account is a small scheduler/config change. Removing it from tracked sources stops stale/zero-output alerts while paused.

Rejected alternatives:

- **Per-decklist Limitless work units:** rejected because the existing code deliberately batches a tournament into one unit to avoid thousands of Cloud Tasks and one-row appends; new-deck filtering keeps batching and fixes late decklists.
- **Pause Twitter in the dashboard only:** rejected because the paused flag belongs in Pulumi infra and untracking is needed to stop perpetual zero-output/stale status.
- **Fix RSS by using per-item units:** rejected as the primary approach because it would emit hundreds of tasks on first deploy; filtering existing identities and chunking only new items keeps batching and produces zero units when feeds are unchanged.
- **Clear or rewrite watermarks:** rejected; old ids are harmless and existing identities protect against reprocessing.

## Decisions

Settled with the human:

- Ship the four fixes in one PR (human, 2026-12-25).
- Pause Twitter in infra and untrack it from the health dashboard, keeping source code for a future account (human, 2026-12-25).
- Trigger a production backfill for missing Limitless decklists after deploy (human, 2026-12-25).
- Set `limitless-tournaments` to weekly output and `pokegym-articles` to quiet (human, selected 2026-12-25).
- Keep `limitless-tournaments` on `DAILY_WEEKLY_OUTPUT` after confirming its 14 consecutive zero-run / 14-day output threshold still allows off-season alerts; accept that residual over marking it quiet (human, confirmed 2026-12-25).

Recorded by the agent (routine/reversible):

- Use injected existing-identity lookup helpers with fail-closed `DiscoverError`, following `loadExistingYouTubeVodIds`.
- Compute Limitless batch unit ids from tournament id plus a short SHA-256 of sorted new deck ids; keep `work()` row shape, identity, and batching unchanged, and carry `tournament_id` in unit metadata so `readTournamentMetadata` keeps row `tournament_id` unchanged.
- Keep the local variant backfill script compiling by injecting an explicit empty existing-deck-id set; that script intentionally re-fetches the 3-month window to rewrite variant fields and is not a scheduled incremental ingest path.
- Filter RSS candidates against latest `rss` identities and keep 25-item chunks of only new items.
- Update tests that used `twitter` or `pokegym-articles` as generic required-source fixtures.

## Repo facts

- `apps/ingest/src/sources/limitless-decklist-source.ts`: discovery dedupes tournaments across tier listings, scrapes standings, dedupes players by `deck_id`, and emits one unit per tournament with `id: tournament.id`, metadata `{ date, event_tier, name, player_count, players, tournament_url }`; `readTournamentMetadata` uses `id: unit.id` and `work()` writes `tournament_id: tournament.id`; `work()` fetches each player's deck with concurrency 20, batches rows into one append, and fails on fetch failures.
- `apps/ingest/src/scripts/backfill-limitless-variants-local.ts:40`: existing local script constructs `makeLimitlessDecklistSource({ bqIngest })` and intentionally re-runs discovery with an empty watermark to rewrite variant fields across the 3-month window.
- `apps/ingest/src/sources/limitless-decklist-source.test.ts`: 15 existing tests include tournament id assertions `["550", "548"]`, watermark filtering by tournament id, dedupe, batching, stable `row_id`.
- `apps/ingest/src/sources/rss-feeds-source.ts`: discovery fetches configured feeds, builds candidates, and chunks by `RSS_BATCH_SIZE = 25` with unit id `hashUnitId(items.map(itemId).join("|"))`; `work()` maps items to rows and appends the chunk in one call.
- `apps/ingest/src/sources/rss-feeds-source.test.ts`: tests cover feed fetch, failed feed skip, article/podcast rows, chunk batching, and legacy chunk unit shape.
- `apps/ingest/src/sources/youtube-vod-source.ts:71-90`: pattern for exported `loadExisting...` helper using `readLatestRawItems`, identity slice, bounded limit, `source_item_id` set mapping, and `DiscoverError` mapping.
- `apps/ingest/src/bigquery/reader.ts`: `readLatestRawItems` supports pre-dedupe `slice: { contentTypes, sources }` and post-dedupe `where` conditions plus limit.
- `apps/ingest/src/bigquery/raw-items.ts:25`: `RawItemsSlice` forbids metadata filters pre-dedupe.
- `apps/ingest/src/bigquery/raw-items.ts`: identity is `(source_item_id, source, content_type)`; latest row wins by `(ingested_at, content_hash, run_id)`.
- `apps/ingest/src/main.ts:92`: `bqClient` is resolved from `BigQueryClient`; lines 99-141 construct the source registry.
- `packages/types/src/ingest-status.ts`: `DAILY_WEEKLY_OUTPUT` and `DAILY_QUIET` exist; `INGEST_SOURCE_HEALTH_CONFIG` currently maps 17 sources including `limitless-tournaments: DAILY_REQUIRED`, `pokegym-articles: DAILY_REQUIRED`, `twitter: DAILY_REQUIRED`; `TRACKED_INGEST_SOURCES` derives from keys.
- `packages/ingest-framework/src/status.ts`: `KNOWN_SOURCES = TRACKED_INGEST_SOURCES`; status iterates those keys.
- `infra/ingest.ts:874-895`: `twitter-daily` scheduler job currently has no `paused` field; `reddit-posts-daily` at line 736 shows Pulumi supports `paused: false`.
- `apps/web/app/features/showcase/demo-artifacts.ts:114-120`: `twitter` catalog entry currently has `tracked: true`; line 197 notes 17 health-tracked sources and 1 untracked.
- `apps/web/app/features/showcase/demo-artifacts.test.ts`: asserts 18 catalog entries with 17 tracked matching `TRACKED_SOURCES`.
- `docs/agents/data-sources.md:94` and `agent-patterns/ingest-architecture.md:81`: both list Twitter as `ENABLED`.
- `packages/ingest-framework/src/status.test.ts`, `packages/db/src/queries/ingest-status-firestore.test.ts`: assert 17 tracked sources and use `twitter`/`pokegym-articles` as generic required-source fixtures.
- `scripts/commands/status.test.ts`, `packages/ingest-framework/src/zero-output.test.ts`, `packages/logic/src/ingest-health.test.ts`: also reference `twitter` fixtures.
- Production triage on 2026-12-25: BQ latest rows `limitless/deck_list` = 48,677 total (official rows: 3,500ish across 13 tournament ids); `rss` = 23 article + 536 podcast; `twitter` latest = 1,377 rows, last ingest 2026-10-29; live Limitless deck link counts exceed stored counts by 346 across tournaments 578 to 587.

## Planning lenses

- **Lenses:** data (triggers: BigQuery `raw_items` identity reads in `limitless-decklist-source.ts` and `rss-feeds-source.ts`; existing-item filters; health/status read model in `ingest-status.ts` and `status.ts`; infra scheduler pause in `infra/ingest.ts`). No UI, API, or skill-authoring lens triggers (`demo-artifacts.ts` is a one-flag catalog metadata update, not a UI component change).
- **Reused pieces:** `readLatestRawItems` in `apps/ingest/src/bigquery/reader.ts` and `RawItemsSlice` in `apps/ingest/src/bigquery/raw-items.ts:25-37`; `BigQueryClient` already resolved at `apps/ingest/src/main.ts:92`; `createWatermarkedSource`/`dedupeUnits` in `packages/ingest-framework/src/watermarked-source.ts`; `hashUnitId` in `rss-feeds-source.ts`; `DAILY_WEEKLY_OUTPUT`/`DAILY_QUIET` in `packages/types/src/ingest-status.ts`; `paused` field pattern in `infra/ingest.ts`.
- **Missing shared pieces:** None. Follow the existing source-local `loadExistingYouTubeVodIds` helper pattern rather than adding a shared abstraction; both new sources have different slices/where/limit needs and are independently testable.

## Slices

### Slice 1: Incremental Limitless decklist discovery

- **Value:** Late-added official decklists are ingested once, without refetching stored decks or losing tournament batching.
- **Scope:** Add exported `loadExistingLimitlessDeckIds(client)` in `apps/ingest/src/sources/limitless-decklist-source.ts`; add `existingDeckIds` dependency; filter new players per tournament after dedupe; include `tournament_id: tournament.id` in unit metadata; make `readTournamentMetadata` prefer `metadata.tournament_id` with `unit.id` fallback; emit unit id `${tournament.id}:${sha(sorted deck ids).slice(0, 16)}` carrying only new players; update `apps/ingest/src/scripts/backfill-limitless-variants-local.ts` to pass an explicit empty existing-deck-id set with a comment explaining its full-window rewrite purpose; wire `main.ts`; update source tests and helper tests.
- **Behavior and failure paths:** Existing deck ids skipped; tournament with all decks existing emits no unit; late-added deck emits a unit containing only the new deck; lookup error returns `DiscoverError` with `source: "limitless-decklists"` before any fetch; work remains one append per tournament and preserves stable `row_id`/metadata including real `metadata.tournament_id` for hashed unit ids.
- **Acceptance criteria:** Test with watermark containing tournament id `550` and existing identities containing `27431` emits a unit for `27432` only; unit id matches `550:<16 hex>`; no-new-decks discovery returns `[]`; lookup failure returns `DiscoverError` and fetch is not called; helper query asserts sources `["limitless"]`, contentTypes `["deck_list"]`, official where clause, limit `100000`, set mapping, and read/decode error mapping; work test with hashed unit id and metadata `tournament_id: "550"` writes row `metadata.tournament_id === "550"`; legacy unit without metadata `tournament_id` falls back to `unit.id`; existing work tests and `backfill-limitless-variants-local.ts` typecheck stay green.
- **Verification:** `pnpm --filter @pokedojo/ingest exec vitest run src/sources/limitless-decklist-source.test.ts`; `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Docs updates:** Source header comment notes incremental identity filtering, batch unit identity, and tournament metadata id.
- **Depends on:** None.
- **Rollback or stop:** Revert Slice 1 independently; no schema or data migration. Stop if BigQuery identity lookup cannot be wired through the existing `BigQueryClient` layer without changing source interfaces beyond dependency injection.

### Slice 2: RSS new-item filtering and batching

- **Value:** Adding one feed item no longer re-ingests all older feed items; unchanged feeds emit zero units.
- **Scope:** Add exported `loadExistingRssItemIds(client)` in `apps/ingest/src/sources/rss-feeds-source.ts`; add `existingItemIds` dependency; filter candidates before chunking; wire `main.ts`; update source tests and helper tests.
- **Behavior and failure paths:** Existing item ids skipped; only new items chunked into batches of 25 with existing hash formula; no new items returns `[]`; lookup failure returns `DiscoverError` with `source: "rss-feeds"` before feed fetch; work unchanged and legacy chunk units still accepted.
- **Acceptance criteria:** Regression test with existing identity for old item and feed containing new + old items emits one unit with only the new item; 25 new items emit one chunk, 26 emit two; lookup failure returns `DiscoverError` and fetch is not called; helper query asserts sources `["rss"]`, contentTypes `["article", "podcast"]`, limit `100000`, set mapping, and read/decode error mapping; existing work tests stay green.
- **Verification:** `pnpm --filter @pokedojo/ingest exec vitest run src/sources/rss-feeds-source.test.ts`; `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Docs updates:** Source header comment notes existing identities are filtered before batching.
- **Depends on:** None.
- **Rollback or stop:** Revert Slice 2 independently; old watermark chunk ids remain inert. Stop if the existing identity lookup needs a schema or reader change.

### Slice 3: Health policy and Twitter pause/untrack

- **Value:** Status reflects real source cadence, and the banned Twitter account stops producing zero-output/stale noise while code stays ready for a new account.
- **Scope:** Change `limitless-tournaments` to `DAILY_WEEKLY_OUTPUT` and `pokegym-articles` to `DAILY_QUIET`; remove `twitter` from `INGEST_SOURCE_HEALTH_CONFIG`; set `paused: true` on `pokedojo-twitter-daily` in `infra/ingest.ts`; set `twitter` catalog `tracked: false`; update `apps/web/app/features/showcase/demo-artifacts.test.ts` and the tracked-count note at `demo-artifacts.ts:197`; update `docs/agents/data-sources.md:94` and `agent-patterns/ingest-architecture.md:81` Twitter status to `PAUSED`; update tests/counts/fixtures.
- **Behavior and failure paths:** Status tracks 16 sources; `limitless-tournaments` allows weekly output gaps and still alerts after 14 consecutive zero runs or 14 days without output; `pokegym-articles` reports `quiet` rather than `zero-output` when stale; `twitter` is absent from status and its scheduler does not dispatch.
- **Acceptance criteria:** Status tests assert 16 tracked sources without `twitter`, `pokegym-articles` quiet classification, and `limitless-tournaments` weekly threshold; `infra/ingest.ts` has `paused: true` on `twitter-daily`; catalog entry has `tracked: false`; showcase catalog test asserts 18 entries with 16 tracked and no `twitter` in tracked ids; `demo-artifacts.ts:197` says 16 health-tracked sources with 2 untracked; `docs/agents/data-sources.md` and `agent-patterns/ingest-architecture.md` mark Twitter `PAUSED`; no test relies on `twitter`/`pokegym-articles` as generic required-source fixtures.
- **Verification:** `pnpm --filter @pokedojo/ingest-framework test` (or root `pnpm test`), `pnpm --filter @pokedojo/db test`, `pnpm --filter @pokedojo/scripts test`, `pnpm --filter web test`, `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Docs updates:** Update Twitter source/infra comments, `docs/agents/data-sources.md` and `agent-patterns/ingest-architecture.md` registered-sources statuses, the showcase trigger-all note, and catalog test expectations.
- **Depends on:** None.
- **Rollback or stop:** Revert Slice 3 independently; Pulumi will unpause the scheduler if reverted. Stop if infra deployment does not run on the PR merge commit and pause must be applied separately.

## Risks and stop points

- **BigQuery lookup limits:** Limitless official identity query scans latest `limitless`/`deck_list` rows and filters official; 100k return limit is well above current ~3k official rows. RSS current ~559 rows. Stop if row counts approach limits or query cost is unacceptable.
- **Identity coverage:** Decklist identity uses `source_item_id` across official decklists; online decklists have separate id namespace but same source/content type. If an id ever collides across platforms, review identity scope.
- **RSS first deploy:** Existing Q4 watermark chunk ids are inert; existing identities must filter all current feed items or the first run would re-ingest them. Verify helper query test and production zero-output run.
- **Partial work failure:** Limitless work can append successful rows then fail on one fetch; next discovery re-emits only missing deck ids from BigQuery identities. Verify with tests/logic review.
- **Hashed unit ids in rows:** The new batch unit id carries a hash suffix; regression tests must prove `metadata.tournament_id` stays the plain tournament id for new units and legacy units still fall back to `unit.id`.
- **Off-season alert residual:** `DAILY_WEEKLY_OUTPUT` still flags `zero-output` after 14 consecutive zero runs or 14 days without output; the 19-day event-to-output span observed can trip this during longer gaps. Human confirmed retaining the weekly window on 2026-12-25.
- **Twitter infra deploy:** Pulumi pause change must actually reach Cloud Scheduler; verify `gcloud scheduler jobs describe pokedojo-twitter-daily` state is `PAUSED` after main deploy.
- **Status dashboard tests:** Removing Twitter changes tracked count; update all fixtures rather than weakening assertions.
- **Backfill timing:** Production backfill for Limitless requires triggering `limitless-decklists` after deploy; verify new rows land and second trigger returns zero.

## Open questions

None.
