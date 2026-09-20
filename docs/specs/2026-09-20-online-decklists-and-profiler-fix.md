# Online Decklist Ingestion + Archetype Profiler Fix

**Status:** Approved design, awaiting plan
**Date:** 2026-09-20

## Problem

Production `archetype_profiles` holds 7 documents. Two independent causes:

1. **Profiler bug.** `archetype-profiler` reads BQ incrementally (`ingested_at > watermark`) but its
   sink is full-replace (deletes every doc not in the current output). Each weekly run profiles only
   the last week's re-appended rows, then wipes the rest. Weights are also computed on ~29× duplicated
   rows (18,564 rows / 637 distinct lists), so `minWeightedLists = 5` is meaningless.
2. **Thin input.** `limitless-decklist-source` crawls only official Play! Pokémon events
   (`/tournaments?type=regional,international,worlds,special`). Limitless's own meta view over the same
   3-month window has 4,830 lists / 25 archetypes; ours has 637 / ~2 tournaments. Online events (the
   bulk of volume, and where new decks like Mega Starmie ex first appear) live on
   `play.limitlesstcg.com` and are never ingested.

Verified: main-site `/tournaments` and `/decks/{id}/results` list official events only, even with
no type filter. Widening the filter is a dead end.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Online source | New source `limitless-play-decklists` crawling `play.limitlesstcg.com` | Only place online lists exist |
| Scope | Ingest every completed Standard PTCG event, no player-count floor | Un-ingested lists are gone after 4 weeks; filtering is a downstream knob |
| Provenance | `event_tier`, `platform`, `organizer`, `player_count`, `tournament_url` on every `deck_list` row | "Clearly see the tournament it came from" |
| Stream identity | Same `source='limitless'`, `content_type='deck_list'` | Profiler consumes one stream; tier is a field, not a partition |
| Label reconciliation | Online `archetype` = display name from `/tournament/{id}/metagame`; `archetype_slug` stored; `variant_name` falls back to archetype | Online display names use the same vocabulary as official `data-deck` |
| Profiler read | `useWatermark: false`, `dedupBySourceItem: true`, format window filter in pass 1 | Aggregation must see the whole window; dedup removes append duplicates |
| Inclusion floor | ≥10 **distinct** decklists in the format window (`minDistinctLists`), replaces `minWeightedLists` | Fringe decks appear fast; `sampleSize` lets UI flag thin profiles |
| Tier weighting | Equal weight; `event_tier` available for a later multiplier | Downstream knob per product owner |
| Format window | Replace release-date lookup with `FORMAT_ROTATIONS` (oldest legal set → rotation date, `TEF: 2026-04-10`); fall back to latest known rotation, then rolling 90 days with a warning | Release dates leak pre-rotation lists (TEF released 2024-03); scheduler posts `{}` so the window must resolve without `format` |
| Rotation dates | `SVI: 2025-04-11`, `TEF: 2026-04-10`. Limitless official-event format labels: SVI-PFL/SVI-ASC through 2026-04-04, TEF-POR from 2026-04-25; 2026-04-10 is the Friday between, matching the 2025 pattern | Hard-coded dates need a cited basis; a wrong date shifts the window by days, not eras |
| Official source writes | `loadItems` → `mergeItems(["source_item_id","source","content_type"])` | Append semantics produced 29× duplicate rows in BQ; both decklist sources now upsert |
| Online watermark | A tournament is marked complete only when every discovered list succeeded (`run.metadata.discoveredIds` vs `succeededIds`) | Marking on any success permanently skipped failed lists |
| Decklist parse gate | Online `work` fails with `WorkError` unless parsed total is exactly 60 | Partial parses (markup drift) must not be written as valid lists |
| Meta format detection | Read `data-key="format" data-value="…"` chip on `/decks` | Limitless changed markup; `meta_snapshot.format` has been `""` since 2026-08-05 |

## Source: `limitless-play-decklists`

`apps/ingest/src/sources/limitless-play-decklist-source.ts`, built with `createWatermarkedSource`.

### Discover

1. Fetch `https://play.limitlesstcg.com/tournaments/completed?game=PTCG&format=STANDARD&type=online&time=4weeks&show=100`,
   paginate `&page=N` until a page yields no `tr[data-date]` rows or a page limit (default 20).
   Also fetch `type=irl` with the same params (community IRL events published on the platform).
2. Per row read `data-date`, `data-name`, `data-organizer`, `data-players`, `data-format`, and the
   `/tournament/{hexId}/standings` href.
3. Skip tournaments whose `hexId` is in the previous watermark's `completedTournamentIds`
   (bounded set, 4-week horizon) unless `params.force`.
4. Fetch `/tournament/{hexId}/metagame`; build `slug → displayName` from
   `a[href*="/metagame/{slug}"]` + row text.
5. Fetch `/tournament/{hexId}/standings`; for each `tr[data-placing][data-name]` with a
   `/player/{playerSlug}/decklist` link emit a unit:

```ts
{
  id: `${hexId}:${playerSlug}`,
  metadata: {
    archetype: displayName,          // from metagame map; slug title-cased if missing
    archetype_slug: slug,
    country,
    event_tier: "online" | "irl",     // from listing `type`
    organizer,
    placement,                        // data-placing
    platform: "online",
    player,                           // data-name
    player_count,
    tournament_date,                  // data-date, ISO date
    tournament_id: hexId,
    tournament_name,
    tournament_url: `https://play.limitlesstcg.com/tournament/${hexId}`,
  },
}
```

Throttle: sequential fetches with a small delay (`params.delayMs`, default 250) and a shared
`User-Agent`. Discovery is bounded by `params.maxTournaments` (default 400).

### Work

Fetch `/tournament/{hexId}/player/{playerSlug}/decklist`, parse the `.decklist` block into
`cards: { category, count, name, number, set }[]` (same shape as the official source; a fixture test
pins the selector). Write one `RawItemRow`:

- `source: "limitless"`, `content_type: "deck_list"`, `category: "meta-analysis"`
- `source_item_id: unit.id`, `row_id: limitless:play:${unit.id}:${runId}`
- `metadata`: unit metadata + `cards`, `total_cards`, `source_url`, `variant_id: null`,
  `variant_name: archetype`
- `published_at: tournament_date`, `tags: [archetype_slug]`

Write via `bqIngest.mergeItems([row], ["source_item_id", "source", "content_type"])` so daily
re-crawls do not append duplicates.

### Watermark

`{ syncedAt, completedTournamentIds: string[] }` — ids seen in the last 35 days.

### Errors

`DiscoverError` on listing/standings/metagame fetch or parse failure (source-level, run fails).
Per-unit `WorkError` on decklist fetch/parse failure (unit fails, run continues). Decklist pages
with zero parsed cards are a `WorkError("empty decklist")`, not a silent zero-card row.

### Registration

- `apps/ingest/src/main.ts`: `"limitless-play-decklists": makeLimitlessPlayDecklistSource({ bqIngest })`
- `infra/ingest.ts`: `pokedojo-play-decklist-sync-daily`, `0 8 * * *` UTC, body
  `{ source: "limitless-play-decklists", params: {} }` (Pulumi only; no gcloud mutations).

## Official source: provenance backfill

`limitless-decklist-source.ts` discover step fetches the listing once per tier
(`type=worlds`, `international`, `regional`, `special`) instead of the combined URL, and stamps
`event_tier`, `platform: "official"`, `player_count` (`data-players`), `tournament_url` on each
unit. Work copies them into `deckData`. Existing rows without `event_tier` decode as `null` and are
treated as `official` by consumers.

## Transform: `archetype-profiler` changes

`apps/ingest/src/transform/archetype-profiler/`

- `pipeline.ts`: `useWatermark: false`; `inputQuery` adds `dedupBySourceItem: true`, `limit: 50000`.
- `params.ts`: `minWeightedLists` → `minDistinctLists` (default 10); `FORMAT_SET_STARTS`/`deriveFormatStart`
  replaced by `FORMAT_ROTATIONS` + `resolveFormatWindow({ format, formatStart, now, windowDays })`.
  Add a rotation row each spring; a stale table (>400 days) degrades to a rolling window and warns.
- `limitless/meta-scraper.ts`: `parseFormatFromPage` reads the selection chip's `data-value` first.
- `pass-filter-weight.ts`: `DecklistMetadataSchema` gains optional `event_tier`, `platform`,
  `player_count`, `tournament_id`, `tournament_url`. Drop archetypes with `< minDistinctLists`
  **distinct `sourceItemId`**; weighting unchanged (equal across tiers).
- `pass-group-variant.ts`: same distinct-list floor per variant group; profile gains
  `sampleSize: number` (distinct lists) and `tierBreakdown: Record<string, number>`.
- `types.ts` + `packages/types` `ArchetypeProfileSchema`: add `sampleSize`, `tierBreakdown`
  (both optional on decode for old docs).
- `sink.ts`: unchanged (full replace is now correct because the read is full-window).

## Web

`apps/web/app/features/workshop/ArchetypeSelect.tsx` and the deck-audit result surface show
`sampleSize` ("based on N lists"); profiles with `sampleSize < 25` get a `Badge` "thin sample".
Primitives from `@pokedojo/ui` only.

## Ops

`docs/specs/archetype-profiler.md` updated (grouping, floor, provenance). After deploy, one manual
run of `limitless-play-decklists` then `archetype-profiler` with `force: true`; expect ≥15 profiles.

## Out of scope

- Switching the official decklist source from `loadItems` to `mergeItems` (append duplicates are
  handled by `dedupBySourceItem`; follow-up ticket).
- Tier-weighted profiling.
- Backfilling online events older than the platform's 4-week window (not available).

## Test plan

- Fixture tests for each `play.limitlesstcg.com` parser (listing, metagame, standings, decklist).
- Profiler unit tests: dedup by `sourceItemId`, distinct-list floor, `sampleSize`/`tierBreakdown`.
- `pass-filter-weight` decodes rows with and without the new provenance fields.
- Existing official-source tests updated for tier stamping.
