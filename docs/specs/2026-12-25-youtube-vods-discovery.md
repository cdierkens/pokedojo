---
title: Restore youtube-vods discovery across season playlists (code-change spec)
status: superseded
date: 2026-12-25
---

# Restore youtube-vods discovery across season playlists (code-change spec)

## Source

- Ticket: [#588](https://github.com/cdierkens/pokedojo/issues/588) "fix(ingest): restore youtube-vods discovery across season playlists"
- Plan: `docs/plans/2026-12-25-youtube-vods-discovery.md` (status: active; approved by Chris 2026-12-25)
- Glossary and ADRs: existing `CONTEXT.md` ingest vocabulary; ADR 0011 append-only `raw_items` and stable identity rules. No new term or ADR.

## Change summary

Change `youtube-vods` discovery from positional 25-video chunk units to one work unit per matching YouTube video using the video id as the unit id, add the 2027 Season playlist id alongside the 2026 Season playlist id, and switch its health config from daily required output to the existing weekly output window. Work code, row identity, BigQuery schema, watermark schema, and infrastructure stay unchanged.

## Code touchpoints

### `apps/ingest/src/sources/youtube-vod-source.ts`

- Update the module header comment (lines 1-10) to say discovery scans the configured season playlists and emits one work unit per matching video.
- Remove `VOD_BATCH_SIZE` and its comment (lines 47-48). Keep `TCG_TITLE_FILTER`, `VS_FILTER`, `TRANSCRIPT_FETCH_CONCURRENCY`, `BatchVideo`, and `readBatchVideos` unchanged.
- In `discoverItems` (lines 134-186), keep the playlist loop, `maxPages = 5`, page loop, and the three title filters (`TCG_TITLE_FILTER`, `VS_FILTER`, `isOnTopic`). For each matching item, append one unit directly to `allUnits`:
  - `id`: `item.videoId` (plain video id, no playlist prefix, no chunk index).
  - `metadata`: `{ playlistId, videos: [{ channelId: item.channelId, channelTitle: item.channelTitle, publishedAt: item.publishedAt, title: item.title, videoId: item.videoId }] }`.
- Delete the `playlistVideos` accumulator and the `for (let i = 0; i < playlistVideos.length; i += VOD_BATCH_SIZE)` chunk loop. Do not change the factory's `createWatermarkedSource` wrapper, `displayName`, `name`, or `work`.
- Leave `work` (lines 191-280) byte-for-byte behaviorally unchanged. It still reads `metadata.videos` through `readBatchVideos`, so a one-video unit writes one row and a legacy queued multi-video unit still writes its batch in one append with stable `row_id = youtube:vod:${candidate.videoId}` (line 260).

### `apps/ingest/src/main.ts`

- In the `"youtube-vods"` source config's `playlistIds` array (lines 172-174), keep `"PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR"` and add `"PLKlaP0LE8p6Q"`. Keep `tournaments: []` unchanged.

### `packages/types/src/ingest-status.ts`

- Change the `INGEST_SOURCE_HEALTH_CONFIG` entry at line 59 from `"youtube-vods": DAILY_REQUIRED` to `"youtube-vods": DAILY_WEEKLY_OUTPUT`. `DAILY_WEEKLY_OUTPUT` already exists at lines 26-30 (`cadence: "daily"`, `outputCadence: "weekly"`, `outputPolicy: "required"`).

### `apps/ingest/src/sources/youtube-vod-source.test.ts`

- Update existing discovery expectations for the new unit shape/id and update the old chunk-watermark test to a video-id watermark test.
- Add tests listed under Test cases 3-5. Keep existing work tests as regression guards (cases 6-9, with case 8 renamed to explain legacy multi-video units).

### `packages/logic/src/ingest-health.test.ts`

- Add the `youtube-vods` classification test under `describe("classifySourceHealth")` (after the existing single test in that block).

### Unchanged files

- `packages/ingest-framework/src/watermarked-source.ts` (reused per-video id dedupe/accumulation).
- `apps/ingest/src/youtube/*` (API client and transcript service).
- `apps/ingest/src/bigquery/*` (append-only writer and row schema).
- `infra/ingest-monitoring.ts` and `infra/ingest.ts` (no infra change).
- `apps/ingest/src/scripts/test-youtube-e2e.ts` (config shape unchanged).

## Data and interface shapes

- `YouTubeVodConfig` stays `{ playlistIds: readonly string[]; tournaments: readonly TournamentRef[] }`.
- Discovered `WorkUnit` shape changes values, not TypeScript shape:
  - `id: string` is now the YouTube video id (for example `"T7uVLd9k5yM"`), never `${playlistId}:${index}`.
  - `metadata: { playlistId: string; videos: ReadonlyArray<{ channelId: string; channelTitle: string; publishedAt: string; title: string; videoId: string }> }`, with `videos.length === 1` for newly discovered units.
- Watermark record shape is unchanged (`{ processedIds: string[], syncedAt: string }`). Newly succeeded ids are video ids. Existing legacy chunk ids (`PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR:0`, `:25`) remain in `processedIds` as inert strings until the existing 1000-id cap ages them out. Failed units are not added to `processedIds`.
- Raw row shape is unchanged: `source: "youtube"`, `content_type: "vod_transcript"`, `source_item_id: videoId`, `row_id: youtube:vod:${videoId}`, metadata fields and `published_at` unchanged. Existing duplicate rows from the one-time reprocess are resolved by newest read + daily compaction per ADR 0011.
- Health config record shape is unchanged. `youtube-vods` now resolves to daily run cadence, weekly output cadence, required policy. `classifySourceOutput`/`classifySourceHealth` behavior is unchanged: `zero-output` begins at 14 consecutive completed zero-output daily runs or when the latest output is older than 14 days.
- No schema, collection, table, route, UI, or external API contract changes. No production Firestore migration or seeding.

## Test cases

Tests listed as changed/new are in `apps/ingest/src/sources/youtube-vod-source.test.ts` unless noted. Changed/new behavior cases 1-5 and 10 must fail before the corresponding implementation change. Cases 6-9 are existing work regression guards that must stay green.

1. **Discovery emits per-video units with video id identity** (replaces the existing "discovers TCG videos from playlists, skipping non-TCG" expectation):
   - Mock `getPlaylistItems` with one matching TCG title (`videoId: "vid1"`) and one non-TCG title (`videoId: "vid2"`).
   - Assert `units` has length 1, `units[0].id === "vid1"`, `units[0].metadata` has `playlistId: config.playlistIds[0]` and `videos` equal to one object containing `videoId: "vid1"` and the matching title.
   - Fails before implementation because the unit id is `${playlistId}:0` and id assertions differ.

2. **Videos already recorded in the watermark are skipped by video id** (replaces "skips chunks already recorded in the watermark"):
   - Build `lastRun` with `watermark: { processedIds: ["vid1"], syncedAt: "2026-05-15T00:00:00Z" }`; mock one matching item `vid1`.
   - Assert discovered units `[]`.
   - Fails before implementation because discovered id is `${playlistId}:0`, not `"vid1"`, so it is not filtered.

3. **A newly uploaded video is discovered after a completed run**:
   - Build `lastRun` with watermark processedIds `["vid-old"]`; mock matching items `[vid-new, vid-old]`.
   - Assert units ids are exactly `["vid-new"]` and its metadata video id is `"vid-new"`.
   - Fails before implementation because the old chunk id includes only the list position and the emitted metadata bundles both videos into one chunk.

4. **Legacy chunk ids in the watermark do not block current videos**:
   - Configure the source under test with `playlistIds: ["pl1"]` (override this test's config); build `lastRun` with watermark processedIds `["pl1:0", "pl1:25"]`; mock two matching items `vid1`, `vid2`.
   - Assert discovered unit ids are `["vid1", "vid2"]` with two one-video units.
   - Fails before implementation because the old code emits `${playlistId}:0` = `"pl1:0"`, which is filtered by the legacy id, and returns `[]`.

5. **Duplicate video ids across playlists collapse to one unit**:
   - Configure two playlist ids (`["pl-a", "pl-b"]`); have `getPlaylistItems` return the same matching `vid1` item for each playlist call.
   - Assert discovered units length 1 and id `"vid1"`.
   - Fails before implementation because old code emits `pl-a:0` and `pl-b:0` as two units.

6. **Work writes one row for a single-video unit** (existing "fetches details + transcript, matches tournament, writes to BQ", with unit produced shape `metadata: { playlistId, videos: [VID1] }`):
   - Assert `rowsWritten === 1`, `content_type === "vod_transcript"`, `source === "youtube"`, `category === "video"`, `row_id === "youtube:vod:vid1"`, and existing metadata assertions (`tournament_id`, `player1`, `player2`, `stage`, transcript text/entries, duration seconds).
   - Passes before implementation as well; guards the unchanged work contract.

7. **Work row identity stays run-independent** (existing "writes rows with a run-independent identity"):
   - Assert `row_id === "youtube:vod:vid1"`, `source_item_id === "vid1"`, one `appendItems` call.

8. **Legacy multi-video queued units still batch in one append** (existing "writes a whole chunk of videos in ONE batched appendItems call", renamed to note legacy compatibility):
   - Call `work` with `metadata.videos` containing VID1 and VID2.
   - Assert `getVideoDetails` called with `["vid1", "vid2"]`, `appendItems` called once with two rows whose `row_id`s are `["youtube:vod:vid1", "youtube:vod:vid2"]`, and `rowsWritten === 2`.

9. **Missing transcript remains graceful** (existing "handles missing transcript gracefully"):
   - One-video unit with transcript `null`; assert `rowsWritten === 1` and metadata `transcript_text === null`.

10. **youtube-vods uses the weekly output threshold** (`packages/logic/src/ingest-health.test.ts`, new test):
    - Build completed daily runs with `rowsWritten: 0`, all with `status: "completed"`.
    - With 3 recent runs and `source: "youtube-vods"`, `classifySourceHealth({ ..., recentRuns: threeRuns }).output.state === "healthy"` and `consecutiveZeroRuns === 3`.
    - With 13 recent runs, state is `"healthy"`.
    - With 14 recent runs, state is `"zero-output"` and `consecutiveZeroRuns === 14`; `health` remains `"healthy"` because the latest run completed recently.
    - Fails before implementation because `youtube-vods` maps to `DAILY_REQUIRED`, whose threshold is 3 zero runs, so the 3-run assertion returns `"zero-output"`.

11. **Playlist config includes both season ids** (verification grep, no separate unit test):
    - `rg -n "PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR|PLKlaP0LE8p6Q" apps/ingest/src/main.ts` prints both ids inside the `youtube-vods` config block.

## Verification commands

- `pnpm --filter @pokedojo/ingest exec vitest run src/sources/youtube-vod-source.test.ts` -> 9 tests pass, 0 failures.
- `pnpm --filter @pokedojo/logic exec vitest run src/ingest-health.test.ts` -> 8 tests pass, 0 failures.
- `pnpm --filter @pokedojo/ingest-framework exec vitest run src/watermarked-source.test.ts` -> all tests pass (existing watermark behavior unchanged).
- `rg -n "PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR|PLKlaP0LE8p6Q" apps/ingest/src/main.ts` -> both playlist ids appear in the `youtube-vods` block.
- `pnpm lint` -> exit 0.
- `pnpm typecheck` -> exit 0.
- `pnpm test` -> exit 0 (all workspace tests pass).
- Post-deploy manual QA from #588: trigger `youtube-vods`; confirm 2027 TCG matches write to BigQuery; run again and confirm already processed videos yield zero new rows; `pnpm ops status` shows healthy output state rather than zero-output after recent output.

## Docs and generated updates

- Update `apps/ingest/src/sources/youtube-vod-source.ts` header comment to reflect per-video discovery across configured season playlists.
- Add this spec at `docs/specs/2026-12-25-youtube-vods-discovery.md`; keep the approved plan at `docs/plans/2026-12-25-youtube-vods-discovery.md` and update ticket #588 with spec/check/approval records.
- No generated files, `docs/INDEX.md` changes, ADRs, glossary terms, or infrastructure docs are required.

## Rollback and stop points

- Rollback is a normal revert of the source, config, health config, and test changes. No migration is needed. If a revert follows a run that stored video ids in the watermark, the old chunk ids remain in `processedIds` (the watermark cap is 1000), so the old code returns to its previous behavior. Appended BigQuery rows keep stable `youtube:vod:<videoId>` identities and dedupe/compaction handle them.
- Stop and return to planning if any legacy multi-video unit or already queued task fails under the updated source tests, if `main.ts` does not resolve to the 2027 playlist id `PLKlaP0LE8p6Q`, if changing `youtube-vods` health config breaks another source's status expectations, or if live discovery returns materially more matching videos than the single-run volume assumed by the plan.

## Open gaps

None.
