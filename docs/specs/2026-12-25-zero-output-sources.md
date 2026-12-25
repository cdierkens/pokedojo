---
title: Resolve remaining zero-output ingest sources
status: superseded
date: 2026-12-25
---

# Resolve remaining zero-output ingest sources

## Source

- Ticket: [#594](https://github.com/cdierkens/pokedojo/issues/594)
- Plan: `docs/plans/2026-12-25-zero-output-sources.md` (`active`)
- Glossary and ADRs: no new glossary term or ADR; ADR 0011 governs append-only `raw_items` identity and stable row ids.

## Change summary

Add existing-identity filters to Limitless decklist discovery and RSS discovery using injected lookups over latest BigQuery `raw_items`, fail closed on lookup errors, preserve batched appends, and keep stable row metadata/identity. Update health policies (`limitless-tournaments` weekly output, `pokegym-articles` quiet), pause and untrack Twitter, and update affected docs/tests.

## Code touchpoints

### Limitless decklists

- `apps/ingest/src/sources/limitless-decklist-source.ts`:
  - Add imports for `createHash` from `node:crypto`, `BigQueryClient` from `../bigquery/client.js`, and `readLatestRawItems` from `../bigquery/reader.js`.
  - Add `EXISTING_DECKLIST_LOOKUP_LIMIT = 100_000`.
  - Export `loadExistingLimitlessDeckIds(client: BigQueryClient): Effect.Effect<ReadonlySet<string>, DiscoverError>` using `readLatestRawItems` with `limit: EXISTING_DECKLIST_LOOKUP_LIMIT`, `slice: { contentTypes: ["deck_list"], sources: ["limitless"] }`, `where: ["JSON_VALUE(metadata, '$.platform') = 'official'"]`, mapping rows to `new Set(rows.map((row) => row.source_item_id))`, and mapping read/decode failures to `DiscoverError` with `source: "limitless-decklists"` and message `Failed to load existing Limitless decklist identities: ${cause.message}`.
  - Change `makeLimitlessDecklistSource` dependencies to include `existingDeckIds: () => Effect.Effect<ReadonlySet<string>, DiscoverError>`.
  - Restructure `discoverItems` to load `const existingDeckIds = yield* deps.existingDeckIds()` before the `Effect.tryPromise` scraping. Keep existing `DiscoverError` mapping for fetch errors.
  - In each tournament standings parse, after `dedupeBy(players, ...)`, filter out players whose `String(player.deck_id)` is in `existingDeckIds`. Skip tournaments with zero remaining players. Emit one unit per tournament with metadata unchanged except adding `tournament_id: tournament.id`; `players` contains only new decks.
  - Unit id formula: `${tournament.id}:${createHash("sha256").update(sortedDeckIds.join("|")).digest("hex").slice(0, 16)}` where `sortedDeckIds = newDecks.map((player) => String(player.deck_id)).sort()`.
  - In `readTournamentMetadata`, set `id: typeof record.tournament_id === "string" ? record.tournament_id : unit.id`.
  - Update source header comment to note incremental identity filtering and hashed batch unit ids.
- `apps/ingest/src/scripts/backfill-limitless-variants-local.ts`:
  - Change line 40 construction to `makeLimitlessDecklistSource({ bqIngest, existingDeckIds: () => Effect.succeed(new Set<string>()) })` with a comment that this local full-window script intentionally ignores existing identities because it re-fetches every deck to rewrite variant fields.
- `apps/ingest/src/main.ts`:
  - Import `loadExistingLimitlessDeckIds` alongside `makeLimitlessDecklistSource`.
  - At line 100 pass `existingDeckIds: () => loadExistingLimitlessDeckIds(bqClient)` (existing `bqClient` at line 92).

### RSS feeds

- `apps/ingest/src/sources/rss-feeds-source.ts`:
  - Add imports for `BigQueryClient` from `../bigquery/client.js` and `readLatestRawItems` from `../bigquery/reader.js`.
  - Add `EXISTING_RSS_LOOKUP_LIMIT = 100_000`.
  - Export `loadExistingRssItemIds(client: BigQueryClient): Effect.Effect<ReadonlySet<string>, DiscoverError>` using `readLatestRawItems` with `limit: EXISTING_RSS_LOOKUP_LIMIT`, `slice: { contentTypes: ["article", "podcast"], sources: ["rss"] }`, mapping rows to `new Set(rows.map((row) => row.source_item_id))`, and mapping read/decode failures to `DiscoverError` with `source: "rss-feeds"` and message `Failed to load existing RSS item identities: ${cause.message}`.
  - Change `makeRssFeedsSource` dependencies to include `existingItemIds: () => Effect.Effect<ReadonlySet<string>, DiscoverError>`.
  - In `discoverItems`, load `const existingItemIds = yield* deps.existingItemIds()` before fetching feeds. After candidates are collected, filter out candidates where `typeof candidate.itemId === "string" && existingItemIds.has(candidate.itemId)`; keep candidates without a string item id as today.
  - Chunk only remaining new candidates by `RSS_BATCH_SIZE = 25`; keep unit id `hashUnitId(items.map((item) => String(item.itemId)).join("|"))` and metadata `{ items }`.
  - Update source header comment to note existing identities are filtered before batching.
- `apps/ingest/src/main.ts`:
  - Import `loadExistingRssItemIds` alongside `makeRssFeedsSource`.
  - In the existing `rss-feeds` config block add `existingItemIds: () => loadExistingRssItemIds(bqClient)`.

### Health policies and Twitter

- `packages/types/src/ingest-status.ts`:
  - Change `"limitless-tournaments": DAILY_REQUIRED` to `"limitless-tournaments": DAILY_WEEKLY_OUTPUT`.
  - Change `"pokegym-articles": DAILY_REQUIRED` to `"pokegym-articles": DAILY_QUIET`.
  - Remove the `twitter: DAILY_REQUIRED,` entry from `INGEST_SOURCE_HEALTH_CONFIG`; `TRACKED_INGEST_SOURCES` becomes 16 keys.
- `infra/ingest.ts`:
  - In the `twitter-daily` Cloud Scheduler job (lines 874-895) add `paused: true,` and update description to note the job is paused until a new X account/context exists.
- `apps/web/app/features/showcase/demo-artifacts.ts`:
  - Set the `twitter` catalog entry (lines 111-117) `tracked: false`.
  - Update line 197 note to `Dry-run dispatch of the 16 health-tracked sources (the full registry also includes 2 untracked ones) through the Cloud Run /dispatch endpoint.`
- `apps/web/app/features/showcase/showcase-render.test.tsx`:
  - Update the zero-output fixture at lines 31-61 from `source: "twitter"` to a tracked required source (for example `reddit-posts`); the render assertion `zero output · none recent` must stay green.
- `docs/agents/data-sources.md`:
  - Change the `twitter` row at line 94 status from `ENABLED` to `PAUSED`.
- `agent-patterns/ingest-architecture.md`:
  - Change the `twitter` row at line 81 State from `ENABLED` to `PAUSED`.

## Data and interface shapes

- `loadExistingLimitlessDeckIds` / `loadExistingRssItemIds` return `Effect.Effect<ReadonlySet<string>, DiscoverError>`; success set contains latest `raw_items.source_item_id` values for the exact source/content-type/where slice.
- `makeLimitlessDecklistSource` deps gain required `existingDeckIds: () => Effect.Effect<ReadonlySet<string>, DiscoverError>`.
- `makeRssFeedsSource` deps gain required `existingItemIds: () => Effect.Effect<ReadonlySet<string>, DiscoverError>`.
- Limitless unit metadata adds `tournament_id: string`; existing fields `date`, `event_tier`, `name`, `player_count`, `players`, `tournament_url` remain. `WorkUnit.id` becomes `${tournamentId}:${16-hex-hash}`; `readTournamentMetadata` resolves `id` from `metadata.tournament_id` with `unit.id` fallback for legacy units.
- BQ row shapes, `row_id`, `content_hash`, `source_item_id`, and `work()` batching are unchanged.
- RSS WorkUnit metadata shape remains `{ items: [...] }`; chunk ids remain 64-char SHA-256 hex of joined item ids.
- `INGEST_SOURCE_HEALTH_CONFIG` keys change from 17 to 16; `limitless-tournaments` resolves to `{ cadence: "daily", outputCadence: "weekly", outputPolicy: "required" }`; `pokegym-articles` resolves to `{ cadence: "daily", outputCadence: "daily", outputPolicy: "quiet" }`; `twitter` is absent from `TRACKED_INGEST_SOURCES`.

## Test cases

Baseline before edits at `fd231270`: targeted ingest source tests 20/20 pass, ingest-framework 76/76 pass, db ingest-status 10/10 pass, scripts 23/23 pass, web demo artifacts 5/5 pass.

1. **Limitless helper loads existing official deck ids** (`limitless-decklist-source.test.ts`): use fake BigQuery client returning one `limitless`/`deck_list` row; assert returned set is `new Set(["27431"])`, captured params `ri_sources` is `["limitless"]`, `ri_contentTypes` is `["deck_list"]`, `limit` is `100000`, and SQL contains `JSON_VALUE(metadata, '$.platform') = 'official'`, `source IN UNNEST(@ri_sources)`, and `content_type IN UNNEST(@ri_contentTypes)`. Fails before implementation because helper does not exist.
2. **Limitless helper maps read/decode errors** (`limitless-decklist-source.test.ts`): rejected query with message `bq down` maps to `DiscoverError` `source === "limitless-decklists"` and message contains `bq down`; malformed row source `"not-a-source"` maps to `DiscoverError` with message containing `Failed to decode rows`. Fails before implementation.
3. **Limitless discovery filters existing deck ids even with tournament watermark** (`limitless-decklist-source.test.ts`): `lastRun.watermark.processedIds = ["550"]`, `existingDeckIds` returns `new Set(["27431"])`, standings has decks `27431` and `27432`; discovery returns one unit with `id === "550:" + sha256("27432").slice(0,16)`, `metadata.tournament_id === "550"`, and `metadata.players` containing only deck `27432`. Fails before implementation (old code emits no unit due to watermark and has no `tournament_id`).
4. **Limitless discovery skips tournaments with no new decks** (`limitless-decklist-source.test.ts`): existing set contains all standings deck ids; discovery returns `[]` and unit id assertions in existing discovery tests updated to hashed pattern plus `metadata.tournament_id` assertion. Fails before behavior filtering because old code emits units for all decks.
4a. **Limitless watermark test rewritten for hashed unit ids** (`limitless-decklist-source.test.ts`): replace the old test at lines 221-249 that expected tournament-id watermark ids `["550", "548"]` to suppress all units. Make it assert two things: legacy tournament-id watermark entries `["550", "548"]` are inert when existing deck identities are empty (units still emitted with hashed ids), and a watermark containing the current hashed unit ids for both tournaments (computed with the same formula) suppresses both units (`units` is `[]`) when existing identities are empty. Fails before implementation because old code uses plain tournament ids and treats `["550", "548"]` as filtering.
5. **Limitless lookup failure fails closed** (`limitless-decklist-source.test.ts`): `existingDeckIds` fails with `DiscoverError`; `source.discover` returns `Left` with same `DiscoverError` and `fetch` is not called. Fails before implementation because lookup is not called.
6. **Limitless work preserves real tournament id for hashed unit ids** (`limitless-decklist-source.test.ts`): unit `{ id: "550:abc123", metadata: { tournament_id: "550", date..., name..., players: [DEFAULT_DECK] } }` writes row `metadata.tournament_id === "550"`; legacy unit without `metadata.tournament_id` and `id: "550"` writes `metadata.tournament_id === "550"`. Fails before implementation because hashed id leaks into `tournament_id`.
7. **Limitless work batching and existing row identity stay green** (`limitless-decklist-source.test.ts`): existing work tests for one append per tournament, stable `row_id` `limitless:deck:27431`, variant fields, and legacy fallback remain passing after constructor dependency updates.
8. **RSS helper loads existing item ids** (`rss-feeds-source.test.ts`): fake BigQuery client returns one `rss`/`article` row; assert set `new Set(["item-old"])`, params `ri_sources` `["rss"]`, `ri_contentTypes` `["article", "podcast"]`, `limit` `100000`, and SQL contains source/content-type `UNNEST` filters. Fails before implementation because helper does not exist.
9. **RSS helper maps read/decode errors** (`rss-feeds-source.test.ts`): rejected query maps to `DiscoverError` `source === "rss-feeds"` containing `bq down`; malformed row maps to `DiscoverError` containing `Failed to decode rows`. Fails before implementation.
10. **RSS discovery emits only new items** (`rss-feeds-source.test.ts`): feed fixture with old item `item-old` and new item `item-new`; `existingItemIds` returns `new Set(["item-old"])`; discovery returns one unit whose `metadata.items` contains only `item-new` and whose id is `hashUnitId("item-new")` (64 hex chars). Fails before implementation because old code emits both items under a chunk hash.
11. **RSS new-item chunking keeps 25-item batches** (`rss-feeds-source.test.ts`): fixture with 25 new items plus 1 existing old item and `existingItemIds = new Set(["item-old"])` yields one unit of 25 new items (old code chunks all 26 into two units including the old item, so this fails before implementation); fixture with 26 new items plus 1 existing old item yields two units sized 25 and 1 containing only new items with deterministic chunk hashes (old code yields 25 and 2 including the old item). Fails before implementation because old code chunks existing and new items together.
12. **RSS lookup failure fails closed** (`rss-feeds-source.test.ts`): `existingItemIds` fails with `DiscoverError`; discovery returns `Left` with that error and `fetch` is not called. Fails before implementation because lookup is not called.
13. **RSS work and legacy chunk compatibility stay green** (`rss-feeds-source.test.ts`): existing work tests including multi-item chunk one-append test pass after adding dependency to constructors.
14. **Health policy classification tests** (`packages/ingest-framework/src/status.test.ts`): update Twitter/pokegym fixtures to tracked required sources (for example `pokebeach-articles`/`tcgplayer-articles`); assert tracked source ids length 16 and `not.toContain("twitter")`; add assertion `pokegym-articles` with 3 zero runs reports `output.state === "quiet"`; add assertion `limitless-tournaments` with 3 zero runs reports `healthy` and with 14 zero runs reports `zero-output`. Fails before config change because pokegym is zero-output and limit tournaments is daily-required.
15. **Health policy fixtures in db/framework/logic/scripts tests**: update `packages/db/src/queries/ingest-status-firestore.test.ts` (count 16, no twitter, pokegym/twitter fixtures moved to required sources), `packages/ingest-framework/src/zero-output.test.ts`, `packages/logic/src/ingest-health.test.ts`, and `scripts/commands/status.test.ts` fixtures away from removed `twitter` tracked source. Tests fail before config update for assertions tied to tracked count/policy; fixture-only changes keep passing.
16. **Showcase catalog and render honor 16 tracked sources** (`apps/web/app/features/showcase/demo-artifacts.test.ts` and `showcase-render.test.tsx`): catalog test asserts 18 catalog entries, 16 tracked ids equal sorted `TRACKED_SOURCES`, `twitter` entry exists with `tracked === false`, and no `twitter` in tracked ids. Render test zero-output fixture uses a tracked required source instead of `twitter` and still asserts `/zero output · none recent/`. Fails before implementation because catalog still has 17 tracked and the render fixture names removed tracked source `twitter`.

## Verification commands

Local checks:

- `pnpm --filter @pokedojo/ingest exec vitest run src/sources/limitless-decklist-source.test.ts src/sources/rss-feeds-source.test.ts`
- `pnpm --filter @pokedojo/ingest-framework test`
- `pnpm --filter @pokedojo/db exec vitest run src/queries/ingest-status-firestore.test.ts`
- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter @pokedojo/scripts test`
- `pnpm --filter web exec vitest run app/features/showcase/demo-artifacts.test.ts app/features/showcase/showcase-render.test.tsx`
- `pnpm lint && pnpm typecheck && pnpm test`

Expected: all targeted suites pass; root lint/typecheck/test pass with 16 tracked health sources.

Post-deploy production QA after merge and main CI deploy:

- Confirm infra deploy applied the paused job: `gcloud scheduler jobs describe pokedojo-twitter-daily --project=pokemon-496719 --location=us-central1 --format='value(state)'` returns `PAUSED`.
- Confirm status output: `pnpm ops status --json` shows 16 tracked sources, no `twitter`, `pokegym-articles` output state `quiet`, and no zero-output state for `limitless-tournaments` on the weekly window.
- Confirm RSS does not re-ingest: `SERVICE_URL=$(gcloud run services describe pokedojo-ingest --region=us-central1 --project=pokemon-496719 --format='value(status.url)')`; `TOKEN=$(gcloud auth print-identity-token)`; POST `{"source":"rss-feeds","params":{}}` to `$SERVICE_URL/dispatch` with bearer token returns `discovered: 0`, `dispatched: 0`, `failed: 0`, and the latest `rss` identity count in BigQuery stays at 559 (no new run rows).
- Confirm Limitless backfill: POST `{"source":"limitless-decklists","params":{}}` to `$SERVICE_URL/dispatch` discovers and dispatches the tournaments with new official decklists (at least 10 tournament units, 0 failed). Wait for the run to complete (`pnpm ops status --json` activeRun null), then compare `COUNT(*)` of latest `raw_items` rows where `source = "limitless"`, `content_type = "deck_list"`, `JSON_VALUE(metadata, '$.platform') = 'official'` against the live unique deck-link count per tournament: at least 346 missing rows are added and per-tournament stored counts match live counts for tournaments 578 to 587. A second dispatch returns `discovered: 0`, `dispatched: 0`, `failed: 0`.
- Confirm `limitless-decklists` status output state is healthy after the backfill and that `twitter` remains absent from `pnpm ops status`.

## Docs and generated updates

- `docs/agents/data-sources.md`: Twitter row status `PAUSED`.
- `agent-patterns/ingest-architecture.md`: Twitter row state `PAUSED`.
- `apps/web/app/features/showcase/demo-artifacts.ts`: Twitter catalog `tracked: false`; trigger-all note counts 16 tracked / 2 untracked.
- Update source header comments for Limitless decklists, RSS feeds, and Twitter scheduler note if needed.
- No generated files, schema migrations, or Firestore documents to rewrite.

## Rollback and stop points

- Revert Slice 1 independently: old tournament-id watermark behavior returns; no schema/data migration and new decklist rows remain valid.
- Revert Slice 2 independently: old feed chunk behavior returns; no schema/data migration and old/new RSS rows remain valid.
- Revert Slice 3 independently: health config and Pulumi `paused: true` revert on next deploy; no source code removed.
- Stop and return to planning if BigQuery identity queries cannot use existing reader/where semantics, if a required source dependency breaks another caller not listed here, or if production backfill shows unexpected decklist duplicates/counts.

## Open gaps

None.
