# Content Creator Ingest Sources

**Date:** 2026-09-05
**Status:** Approved (brainstorm 2026-09-05)
**Depends on:** Research audit `docs/research/content-creators-audit.md` (2026-09-05)

## Problem

Ingested Pokémon TCG content is breadth-first: `youtube-community` discovers via
three keyword queries (30-day window, 25 results/query, `main.ts:105-109`), so
top creators (AzulGG, OmniPoke, Tricky Gym, ZapdosTCG, Celio's Network, …) are
caught only haphazardly and consistent series (OmniPoke "Top 10 Decks", Tricky
Gym tabletop, Celio's tier lists) are missed. Long-form strategy articles
(Celio's Substack) and competitive meta podcasts (Uncommon Energy, Meta Pod)
have **no** source at all — no podcast or blog RSS is ingested.

The audit (`docs/research/content-creators-audit.md`) recommends five actions.
This spec covers all five.

## Goals

- Add a channel-scoped `youtube-creators` source that reliably captures every
  upload from a fixed, verified channel list.
- Add a generic `rss-feeds` source that ingests Substack articles and podcast
  episode metadata/show notes from plain RSS feeds.
- Expand the `youtube-community` keyword queries to cover rogue/expanded/tabletop.
- Wire both new sources through the full pipeline: registry, queue mapping,
  Cloud Scheduler, BigQuery, tests, and docs.
- Cover the retro-format gap by adding Whimsicast to the channel list (no
  separate retro source).

## Non-Goals

- **No newsletter adapter wiring.** `adapters/collect.ts` calls deprecated
  direct-API adapters and does not read BQ `youtube` rows. New sources write to
  BQ `raw_items` for grounding/training only. Newsletter integration is a
  separate effort.
- **No podcast transcription in v1.** RSS feeds carry show notes (description),
  not transcripts. Pairing episode audio with the YouTube transcript pipeline is
  out of scope.
- **No note.com scraping** for Whimsicast's retro collection — the YouTube
  channel covers it.
- **No `content-filter.ts` changes.** Existing allow/block lists are reused.
- **No changes to the deprecated `adapters/youtube.ts`** newsletter adapter.
- **No BQ schema migration.** `content_type` is a loose string; new values
  (`article`, `podcast`, `community_video`) need no schema change.

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Channel discovery | Uploads playlist via `channels` endpoint (`forHandle`) | 1 unit/req vs search's 100; deterministic full history; newest-first pagination is incremental-friendly; handles are stable/verifiable config |
| Source shape | New `youtube-creators` source, not extending `youtube-community` | Independent watermark/run/scheduler; keyword search and channel scoping are different concerns |
| BQ rows | `source: "youtube"`, `content_type: "community_video"`, `category: "video"` | Flows through the same downstream path as `youtube-community`; does not collide with decision-trainer (reads `source="youtube" AND content_type="vod_transcript"`) |
| RSS shape | One generic `rss-feeds` source with per-feed config | Both article + podcast feeds are plain RSS; low volume; minimizes infra ceremony |
| RSS BQ `source` | Single `source: "rss"` literal + per-feed `metadata.feed_key`/`feed_name` | `RawItemRow.source` is a strict `SourceLiteral` union; one new literal keeps the mapping surface small. Per-feed identity lives in metadata |
| Podcast body | Description/show-notes only | RSS has no transcript; transcription deferred |
| Watermark | `createWatermarkedSource` (dedup by unit id) | Auto-dedup, no module state; matches `youtube-vods`/`pokegym` |
| Code reuse | Duplicate the ~40-line work body (as `youtube-community`) | Consistent with existing self-contained source style (youtube-vods/community already duplicate `parseDuration`/`slugify`); zero risk to the existing source |

## Verified Feeds (fetched 2026-09-05)

| Feed | URL | Serves |
|------|-----|--------|
| Celio's Network (Substack) | `https://celiosnetwork.substack.com/feed` | RSS 2.0 + `content:encoded` (full body) — HTTP 200 |
| Uncommon Energy (podcast) | `https://anchor.fm/s/8755b1a8/podcast/rss` | RSS 2.0 — HTTP 200 |
| Meta Pod (podcast) | `https://anchor.fm/s/238c39d0/podcast/rss` | RSS 2.0 — HTTP 200 |

Note: `podcasters.spotify.com/pod/show/<slug>/feed` redirects to a marketing
HTML page — do **not** use it. The anchor.fm `/s/{hash}/podcast/rss` URLs
(resolved via the iTunes Lookup API) are the real feeds.

## Modules

### 1. `apps/ingest/src/youtube/api-client.ts` — extend `YouTubeApiClient`

Add one method to the interface and factory:

```typescript
readonly getChannelUploadsPlaylistByHandle: (
  handle: string, // e.g. "@AzulGG"
) => Effect.Effect<string, YouTubeApiError>;
```

Implementation: `GET /channels?part=contentDetails&forHandle={handle}`; read
`items[0].contentDetails.relatedPlaylists.uploads` (via the existing `prop`/`str`
helpers). Fail with `YouTubeApiError` if the channel is unknown or the playlist
ID is missing.

### 2. `apps/ingest/src/sources/youtube-creators-source.ts` — new source

```typescript
export interface YouTubeCreatorsConfig {
  /** Channel list — `handle` (with `@`) resolves the uploads playlist; `title` used for display + slug tag */
  readonly channels: readonly { readonly handle: string; readonly title: string }[];
  /** Playlist pages scanned per channel per run (default 3) */
  readonly maxPagesPerChannel?: number;
}

export const makeYouTubeCreatorsSource = (deps: {
  bqIngest: BigQueryIngest;
  config: YouTubeCreatorsConfig;
  transcript: TranscriptService;
  youtube: YouTubeApiClient;
}): Source;
```

- Wrapped in `createWatermarkedSource` (dedup by `videoId`).
- **discoverItems:** per channel → `getChannelUploadsPlaylistByHandle(handle)` →
  `getPlaylistItems(playlistId)` paged (cap `maxPagesPerChannel`, default 3) →
  dedup across channels by `videoId` (Set) → units with metadata
  `{ channelId, channelTitle, publishedAt, title }`. No date filter — the
  watermark dedup handles re-processing; playlist pages are newest-first.
  Invalid handles fail loudly as `DiscoverError` (correctable in config).
- **work:** identical shape to `youtube-community-source.ts:188-266`:
  `getVideoDetails([videoId])` → `isOnTopic(title)` (block → `rowsWritten: 0,
  skipped: "off-topic"`) → `getTranscript(videoId)` → build row → `loadItems`.
- Row: `source: "youtube"`, `content_type: "community_video"`,
  `category: "video"`, `tags: [slugify(channelTitle)]`, metadata
  `{ channel_id, channel_name, transcript_text, video_id, duration_seconds,
  view_count, like_count, comment_count, thumbnail_url, published_at }`.
- Errors: `DiscoverError` in discover, `WorkError` in work (explicit mapping,
  per AGENTS.md). No `try/catch`.

### 3. `apps/ingest/src/rss/parser.ts` — new RSS/Atom parser

```typescript
export interface RssItem {
  readonly guid: string | null;
  readonly link: string;
  readonly title: string;
  readonly publishedAt: string | null;
  readonly author: string | null;
  readonly contentHtml: string | null;   // content:encoded, else description
  readonly enclosureUrl: string | null;
}

export const parseRssFeed: (xml: string) => readonly RssItem[];
```

cheerio `xmlMode`, modeled on `apps/ingest/src/pokegym/scraper.ts`. GUID =
`guid` element, else `link`. Body = `content:encoded`, else `description`.
Enclosure = `enclosure[url]` (podcasts).

### 4. `apps/ingest/src/sources/rss-feeds-source.ts` — new source

```typescript
export interface RssFeedConfig {
  readonly feeds: readonly {
    readonly feedKey: string;         // e.g. "celios-network"
    readonly feedName: string;        // e.g. "Celio's Network"
    readonly url: string;             // verified feed URL
    readonly category: RawItemRow["category"];
    readonly contentType: string;     // "article" | "podcast"
  }[];
}

export const makeRssFeedsSource = (deps: {
  bqIngest: BigQueryIngest;
  config: RssFeedConfig;
}): Source;
```

- Wrapped in `createWatermarkedSource` (dedup by `guid ?? link`).
- **discoverItems:** per feed → `Effect.tryPromise` fetch (`r.text()`), explicit
  `DiscoverError` mapping → `parseRssFeed(xml)` → units with metadata
  `{ feedKey, feedName, title, link, publishedAt, author, contentHtml,
  enclosureUrl }`.
- **work:** `isOnTopic(title)` → extract body text from `contentHtml` via an
  HTML-to-text helper (extend `extractArticleBody` from `pokegym/scraper.ts` or
  a small local helper) → build row.
- Row: `source: "rss"`, `category`/`content_type` from the feed's config (looked
  up by `feedKey`), `tags: [feedKey]`, metadata
  `{ feed_key, feed_name, author, body_text, source_url, word_count,
  enclosure_url }`, `published_at` from `pubDate`.
- Errors: `DiscoverError` in discover, `WorkError` in work.

### 4a. `apps/ingest/src/bigquery/schema.ts` — schema literal additions

`RawItemRow.source` is a strict `SourceLiteral` union and
`RawItemRow.content_type` a `ContentTypeLiteral` union. Add:

- `SourceLiteral` += `"rss"`.
- `ContentTypeLiteral` += `"podcast"`.
- `NewsletterItemSchema` source literal (`adapters/newsletter-item.ts`) +=
  `"rss"` (the `fromBqSource` Record in `schema.ts` is exhaustive over the BQ
  literals and must map `"rss" → "rss"`; `LEGACY_SOURCE_LABELS` gains
  `"rss": "RSS"`). The BQ table's `source`/`content_type` columns are STRING —
  **no BQ migration needed**.

### 5. `apps/ingest/src/main.ts` — registration + config

- Register both sources in `SourceRegistryLayer` (mirroring
  `youtube-community` at `main.ts:102`):
  - `youtube-creators` with 11 channels (by handle): `@AzulGG` (AzulGG),
    `@OmniPoke` (OmniPoke), `@TrickyGym` (Tricky Gym), `@ZapdosTCG` (ZapdosTCG),
    `@CeliosNetwork` (Celio's Network), `@RahulReddy` (Rahul Reddy),
    `@ForTheWinTCG` (ForTheWinTCG), `@TimDanklin` (Tim Danklin),
    `@TrustYourPilotTCG` (TrustYourPilot), `@BruceBuildsDecks` (Bruce Builds
    Decks), `@Whimsicast` (Whimsicast — retro gap). Handles are verified at
    first run by the `channels` endpoint; an invalid handle fails discover
    loudly and is fixed in config.
  - `rss-feeds` with the three verified feeds.
- Expand `youtube-community` `queries` (add): `"pokemon tcg rogue deck"`,
  `"pokemon tcg expanded"`, `"pokemon tcg tabletop"`.
- Add `"QUEUE_RSS"` to the env-reading loop at `main.ts:48`.

### 6. `apps/ingest/src/services/cloud-dispatcher.ts` — queue mapping

Add to `SOURCE_TO_QUEUE_KEY`:

```typescript
"youtube-creators": "QUEUE_YOUTUBE",
"rss-feeds": "QUEUE_RSS",
```

### 7. `infra/ingest.ts` — queue + schedulers

- New `queueRss` (`pokedojo-ingest-rss`): 1 dispatch/sec, 2 concurrent, same
  retry config as the other low-rate queues.
- Wire `QUEUE_RSS` env on the Cloud Run service (`infra/ingest.ts` env block,
  near line 199).
- New scheduler jobs:
  - `pokedojo-youtube-creators-daily` — `45 8 * * *` UTC, POST
    `/dispatch { source: "youtube-creators" }`.
  - `pokedojo-rss-feeds-daily` — `0 13 * * *` UTC, POST
    `/dispatch { source: "rss-feeds" }`.

## Tests

- `apps/ingest/src/youtube/api-client.test.ts` (new describe block):
  `getChannelUploadsPlaylistByHandle` with mocked `fetch` (`vi.stubGlobal`) —
  success, missing playlist, API error.
- `apps/ingest/src/sources/youtube-creators-source.test.ts` (new): mock
  `YouTubeApiClient` (incl. `getChannelUploadsPlaylist`), `TranscriptService`,
  `BigQueryIngest`. Assert: uploads playlist resolved per channel, cross-channel
  dedup, work row shape (`content_type: "community_video"`, `source: "youtube"`,
  `row_id: "youtube:community:{videoId}:{runId}"`), off-topic skip, transcript
  fetch.
- `apps/ingest/src/sources/rss-feeds-source.test.ts` (new): mock `fetch` with a
  fixture RSS document; assert discover produces units per item, work maps
  `content:encoded` → `body_text`, row has `source: "rss"` + per-feed
  `metadata.feed_key`, `category`/`content_type` from config, `published_at`
  parsing.
- `apps/ingest/src/rss/parser.test.ts` (new): fixture feeds — `content:encoded`
  vs `description`, GUID fallback to link, enclosure, malformed XML → `[]`.
- Keep `youtube-community-source.test.ts` passing (config change only).

## Docs

- `docs/agents/data-sources.md` — add `youtube-creators` and `rss-feeds` rows to
  the Registered Sources table; fix stale `r/PTCG` → `r/pkmntcg` note (code
  targets `r/pkmntcg`).
- `docs/research/content-creators-audit.md` — mark the five recommended actions
  as implemented (or reference this spec).

## Verification

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` (root).
- Local smoke: `pnpm --filter @pokedojo/ingest` unit tests for the two new
  sources + api-client.
- Deploy: `pulumi up` for the queue + schedulers (per `infra-changes` skill —
  Pulumi IAC only, no `gcloud` mutations), then trigger a manual dispatch
  (`triggering-ingest-runs` skill) and verify rows land via
  `querying-bigquery`.

## Out of Scope / Follow-ups

- Newsletter adapter wiring for the new sources.
- Podcast transcription (pair RSS episodes with the YouTube transcript
  pipeline).
- Whimsicast note.com retro archive.
- Adding more channels/feeds over time (config-only change).