---
title: Restore youtube-vods discovery across season playlists
status: superseded
date: 2026-12-25
---

# Restore youtube-vods discovery across season playlists

## Ticket

- Issue: [#588](https://github.com/cdierkens/pokedojo/issues/588) "fix(ingest): restore youtube-vods discovery across season playlists".
- Problem: `youtube-vods` has written zero rows since 2026-10-02. The source only scans the 2026 Season playlist (`PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR`), while current uploads are in the 2027 Season playlist (`PLKlaP0LE8p6Q`). Its watermark also stores positional chunk ids (`PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR:0` and `:25`), so any future upload that lands in those chunk positions is filtered out before work runs.
- Intended outcome: `youtube-vods` discovers and ingests TCG match VODs from both the 2026 and 2027 season playlists, including videos uploaded after the previous run, and does not re-fetch videos it has already processed.
- Done criteria:
  - 2027 playlist `PLKlaP0LE8p6Q` is configured in `youtube-vods` and the 2026 playlist stays configured.
  - Discovery emits one work unit per matching video with the YouTube video id as the unit id.
  - A new matching upload after a completed run is discovered even when older videos in the same playlist are already watermarked.
  - Duplicate matching videos are deduped within and across playlists.
  - `youtube-vods` uses the weekly output window (`DAILY_WEEKLY_OUTPUT`).
  - Source and health tests cover both changes; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass.
- Worktree: branch `fix/youtube-vods`, path `.worktrees/fix-youtube-vods`.

## Scope and non-goals

In scope:

- Add the 2027 Season playlist id to the production `youtube-vods` config.
- Replace positional chunk unit ids with per-video unit ids so the existing `createWatermarkedSource` watermark dedupes videos rather than list positions.
- Reuse the existing title filters, YouTube API client, transcript service, BigQuery row shape, and stable `row_id` (`youtube:vod:<videoId>`).
- Set `youtube-vods` to the existing `DAILY_WEEKLY_OUTPUT` health config.
- Update source tests and add a health classification test for the selected policy.

Non-goals:

- Fixing `twitter`, `limitless-tournaments`, `limitless-decklists`, `pokegym-articles`, `rss-feeds`, or other zero-output sources.
- Auto-discovering future season playlists from the YouTube channel API. Season playlist ids stay a static config list.
- Changing title filters, transcript fetching, BigQuery schema, `row_id`, raw-row dedupe, or compaction.
- Changing alert policy thresholds or infrastructure.
- Seeding or editing the production Firestore watermark.
- Populating the currently empty `tournaments` list used for VOD tournament linkage.

## Behavior and systems model

- **Discovery:** for each configured playlist id, traversal keeps the existing 5-page cap and 50-item page size through `YouTubeApiClient.getPlaylistItems`. Matching still requires `TCG_TITLE_FILTER`, `VS_FILTER`, and `isOnTopic`. Each matching video emits one unit `{ id: video.videoId, metadata: { playlistId, videos: [video] } }`. The `videos` array shape stays so `work()` remains compatible with any already-queued legacy chunk unit.
- **Dedupe and watermark:** `createWatermarkedSource` drops duplicate ids within one discovery batch and drops ids present in the previous run's `watermark.processedIds`. A successful unit records its video id as a processed id; a failed unit is not recorded and is retried next run. Watermark ids accumulate up to the existing cap of 1000. Old chunk ids stay in the watermark as inert strings until naturally aged out.
- **One-time reprocess:** on the first run after deploy, existing matching videos do not match the old chunk ids, so every matching video in the 2026 and 2027 playlists is processed once. Rows keep `row_id = youtube:vod:<videoId>`, so read paths keep the newest row and the daily compaction removes superseded rows. Existing transcripts are re-fetched once for those videos.
- **Work failure paths:** playlist API failures still map to `DiscoverError`; video-details, transcript, and BigQuery failures still map to `WorkError`; no new retry/error classes. Because failed unit ids are not watermarked, a failed video is retried on the next run.
- **Health classification:** `INGEST_SOURCE_HEALTH_CONFIG["youtube-vods"]` moves from `DAILY_REQUIRED` to `DAILY_WEEKLY_OUTPUT` (daily run cadence, weekly output cadence, required policy). The shared classifier therefore reports `zero-output` only after 14 consecutive zero-output daily runs or when the last output is older than 14 days. The current 3-run/72-hour alert stops; a long event gap over 14 days still alerts, as accepted by the human.

## Approach and tradeoffs

Chosen approach: per-video unit identity plus adding the 2027 playlist and switching the source to the existing weekly output window. This directly fixes both failure causes with low scope: the existing watermark framework already handles arbitrary unit ids, and the work function's metadata array keeps legacy queued units safe.

Main tradeoffs:

- Per-video units lose the 25-video batched YouTube details call and batched BigQuery append. At observed volume (21 matching videos in the first 100 entries of the 2027 playlist; 14 in the first 100 of the 2026 playlist; 58 total VOD rows ever), the extra API and append calls are negligible compared with transcript fetches that already happen per video.
- Accepting one-time reprocessing costs a one-time transcript refetch and temporary duplicate raw rows until compaction. It avoids an out-of-band production Firestore edit.
- Keeping the playlist list static means a future season needs a config line. Given the 2027 season id is stable, that is lower maintenance than adding channel playlist enumeration.
- The weekly output window avoids hard-quiet hiding but still alerts during long off-season gaps over 14 days.

## Decisions

Settled with the human:

- Add the 2027 Season playlist while keeping the 2026 Season playlist (human).
- Use per-video unit identity with the YouTube video id, accepting loss of chunk batching (human).
- Accept a one-time re-ingest of videos already in BigQuery instead of seeding the Firestore watermark (human).
- Give `youtube-vods` the weekly output window (`DAILY_WEEKLY_OUTPUT`) rather than marking it quiet or keeping the daily required window (human).

Recorded by the agent (routine, reversible, or required to honor existing architecture):

- Use the plain YouTube video id as the unit id, not `playlistId:videoId`; the same video appearing in two playlists should dedupe to one unit, and the id matches `source_item_id` and `row_id`.
- Keep `work()` accepting `metadata.videos` arrays so legacy queued work units still process; discovery emits single-video arrays.
- Reuse `createWatermarkedSource`, existing filter constants, `YouTubeApiClient`, `TranscriptService`, `BigQueryIngest.appendItems`, and the stable row id.
- Reuse `DAILY_WEEKLY_OUTPUT` and the existing `classifySourceOutput` thresholds rather than adding a policy variant.
- No new domain term or ADR is needed; ADR 0011's append-only/stable-identity rules already cover the row identity, and the existing glossary covers the ingest concepts.

## Rejected alternatives

- **Only add the 2027 playlist:** rejected because chunk ids `:0` and `:25` already in the watermark would still drop future uploads, and the 2027 playlist would ingest once then freeze.
- **Content-hash or per-chunk unit ids:** rejected because every new upload changes chunk 0's membership, causing repeated transcript fetches and duplicate appends for up to 24 old videos per event.
- **Seed the watermark from BigQuery:** rejected by the human; a one-time re-ingest is simpler than an out-of-band production document write and rollback.
- **Mark `youtube-vods` quiet:** rejected by the human because they want an alert after a sustained absence. Keeping daily required was also rejected because event gaps are normal.
- **Auto-discover season playlists from channel APIs:** rejected; single season playlist ids are stable and a manual config line is cheaper than new discovery logic.

## Repo facts

- `apps/ingest/src/main.ts:169-179` configures `youtube-vods` with only `PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR` and `tournaments: []`.
- `apps/ingest/src/sources/youtube-vod-source.ts:45-50` defines title filters, `VOD_BATCH_SIZE = 25`, and transcript concurrency; lines 138-183 loop playlists/pages, filter titles, and emit chunk units with `id: \`${playlistId}:${String(i)}\``; lines 191-295 implement work with batched details/transcript fetches and one append; line 260 uses `row_id: \`youtube:vod:${candidate.videoId}\``.
- `packages/ingest-framework/src/watermarked-source.ts:109-164` implements `createWatermarkedSource`: `computeWatermark` accumulates `previousWatermark.processedIds` plus succeeded ids (cap 1000), while `discover` filters out ids present in the previous watermark.
- `apps/ingest/src/youtube/api-client.ts:179-206` fetches playlist items by 50-item page and maps `snippet.resourceId.videoId` to `videoId`.
- `packages/types/src/ingest-status.ts:26-30,42-60` defines `DAILY_WEEKLY_OUTPUT` and currently maps `"youtube-vods": DAILY_REQUIRED` at line 59.
- `packages/logic/src/ingest-health.ts:24-27,35-36,81-82` maps weekly output cadence to 14 days and computes the zero-run threshold; `packages/logic/src/ingest-health.test.ts:118-145` already covers generic weekly output thresholds.
- `packages/db/src/queries/ingest-status-firestore.test.ts:118-127` uses `youtube-vods` only as a sample name for a running-run test.
- `apps/ingest/src/sources/youtube-vod-source.test.ts` has 6 existing tests covering discovery filtering, chunk watermark skip, work, stable row id, batched append, and missing transcript.
- Live evidence (read-only checks on 2026-12-25): `pnpm ops status` shows `youtube-vods` healthy with `zero-output`, last output `never recent`, run `0/0`; BigQuery has 58 `vod_transcript` rows with max `ingested_at` 2026-10-02; latest Firestore run watermark has `processedIds: ["PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR:0", "PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR:25"]`, `syncedAt: 2026-10-02T08:45:18.649Z`; the 2027 playlist's first 100 entries include 21 matching TCG videos (for example `T7uVLd9k5yM` uploaded 2026-12-11), none in BigQuery; the 2026 playlist's first 100 include 14 matching videos, all already in BigQuery.
- Baseline on `29947c49`: `pnpm --filter @pokedojo/ingest exec vitest run src/sources/youtube-vod-source.test.ts` passes 6 tests; `pnpm --filter @pokedojo/logic exec vitest run src/ingest-health.test.ts` passes 7 tests.

## Planning lenses

- **Lenses:** data (triggers: ingest pipeline `apps/ingest/src/sources/youtube-vod-source.ts`, source config `apps/ingest/src/main.ts`, BigQuery `raw_items` writes, watermark persistence in `packages/ingest-framework`, source health config in `packages/types`/`packages/logic`).
- **Reused pieces:** `createWatermarkedSource`/`dedupeUnits` at `packages/ingest-framework/src/watermarked-source.ts` for per-video id dedupe/accumulation; `BigQueryIngest.appendItems` in `apps/ingest/src/bigquery/ingest.ts` for raw writes; `YouTubeApiClient.getPlaylistItems`/`getVideoDetails` and `TranscriptService` for fetch/transcript; `DAILY_WEEKLY_OUTPUT` and `classifySourceOutput` for weekly health; existing `youtube-vod-source.test.ts` and `ingest-health.test.ts` seams.
- **Missing shared pieces:** `None`. No new store, schema, queue, contract, migration, or shared helper is needed; the existing watermark shape (`processedIds`) and append-only raw-row identity are reused.

## Slices

### Slice 1: Per-video VOD discovery on the 2026 and 2027 playlists

- **Value:** New TCG VODs publish into the pipeline again, including the current 2027 season, without reprocessing already-watermarked videos on later runs.
- **Scope:** Change `discoverItems` in `youtube-vod-source.ts` to emit one unit per matching video with `id: video.videoId` and `metadata: { playlistId, videos: [video] }`; add `PLKlaP0LE8p6Q` alongside the existing playlist in `main.ts`; update source header comment; update source tests.
- **Behavior and failure paths:** Matching filters unchanged; duplicates within a playlist and across playlists collapse to one video id; previous watermark video ids skipped; a new video id not in watermark is discovered; playlist API errors remain `DiscoverError`; work failures map to `WorkError` and are retried because failed ids are not watermarked; work still accepts legacy multi-video metadata units.
- **Acceptance criteria:**
  - Discovery of one matching video emits one unit with id = `vid1` and metadata.videos containing that video.
  - Discovery skips a video whose id is in the previous watermark.
  - Discovery after a completed run returns only a newly added video id while an older watermarked video remains skipped.
  - Duplicate video ids across playlist pages/playlists emit one unit.
  - Work on a single-video unit writes one row with `row_id: youtube:vod:<videoId>` and existing metadata/transcript behavior.
  - `apps/ingest/src/main.ts` includes both `PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR` and `PLKlaP0LE8p6Q`.
- **Verification:** `pnpm --filter @pokedojo/ingest exec vitest run src/sources/youtube-vod-source.test.ts`; `rg -n "PLKlaP0LE8p6Q" apps/ingest/src/main.ts`; `pnpm --filter @pokedojo/ingest typecheck` if available or full `pnpm typecheck`.
- **Docs updates:** Source header comment in `youtube-vod-source.ts`; plan/spec docs in `docs/plans` and `docs/specs`.
- **Depends on:** None.
- **Rollback or stop:** Revert the commit; no schema or data migration. Because old chunk ids remain in the watermark, rollback returns to the previous skip behavior without corrupting data. Stop if the per-video unit shape breaks a legacy queued-unit test or if work requires an interface change beyond metadata compatibility.

### Slice 2: Weekly output window for youtube-vods

- **Value:** Normal event gaps no longer trigger the 72-hour zero-output alert, while a sustained absence over 14 days still surfaces.
- **Scope:** Map `"youtube-vods": DAILY_WEEKLY_OUTPUT` in `packages/types/src/ingest-status.ts`; add a logic test using `source: "youtube-vods"` showing 3 zero daily runs stay healthy and 14 zero runs (or output older than 14 days) become `zero-output`.
- **Behavior and failure paths:** Existing classifier semantics unchanged; failed/running runs are excluded; `health` remains healthy/running separately from `output`; no alert policy changes.
- **Acceptance criteria:**
  - `classifySourceHealth` for `youtube-vods` with 3 recent completed zero-output daily runs reports `output.state === "healthy"`.
  - With 14 completed zero-output daily runs, or a last output older than 14 days, it reports `output.state === "zero-output"`.
  - Existing `classifySourceOutput` tests and status/db tests remain green.
- **Verification:** `pnpm --filter @pokedojo/logic exec vitest run src/ingest-health.test.ts`; full `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Docs updates:** None beyond plan/spec; `docs/specs/2026-12-21-source-health-accuracy.md` remains accurate because it defines thresholds generically.
- **Depends on:** Slice 1 (keeps the deploy as one coherent fix).
- **Rollback or stop:** Revert to `DAILY_REQUIRED`; no data impact. Stop if another tracked source's tests assume `youtube-vods` has the daily-required policy.

## Risks and stop points

- **One-time reprocess cost:** First run after deploy refetches transcripts for all matching videos in both playlists and appends duplicate raw rows until daily compaction. Stop if row identity differs from `youtube:vod:<videoId>` or transcript failures exceed the retry budget; verify rows dedupe by identity.
- **Long-event-gap alert remains:** With weekly output policy, a gap over 14 days still produces zero-output alerts. Accepted by the human; do not silently switch to quiet without a new decision.
- **API call volume:** Per-video details calls and BQ appends increase versus chunking; current volume is low (21 matches in the first 100 of 2027 playlist, 14 in first 100 of 2026 playlist, 58 rows historically). Stop and reconsider batching with video-level watermark support if quota or run time becomes material.
- **Playlist drift:** A future season requires adding its playlist id; 2027 is stable. Stop only if YouTube API stops returning the configured playlist.
- **Legacy watermark ids:** Old chunk ids remain in `processedIds` until the 1000-id cap ages them out; they are inert and do not block new video ids. Do not edit production Firestore.

## Open questions

None.

## Follow-up candidates

- Title: Triage the remaining zero-output sources (`limitless-tournaments`, `limitless-decklists`, `pokegym-articles`, `rss-feeds`, `twitter`) | Source: 2026-12-25 ops status after #573.
- Title: Populate `youtube-vods` tournament matching config (currently `tournaments: []`) | Source: `apps/ingest/src/main.ts:175`.
