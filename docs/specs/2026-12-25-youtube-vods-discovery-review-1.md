---
title: Restore youtube-vods discovery across season playlists (review 1 amendment)
status: active
date: 2026-12-25
Supersedes: docs/specs/2026-12-25-youtube-vods-discovery.md
---

# Restore youtube-vods discovery across season playlists (review 1 amendment)

## Source

- Ticket: [#588](https://github.com/cdierkens/pokedojo/issues/588) "fix(ingest): restore youtube-vods discovery across season playlists"
- Plan: `docs/plans/2026-12-25-youtube-vods-discovery-review-1.md` (status: active; approved by Chris 2026-12-25; supersedes `docs/plans/2026-12-25-youtube-vods-discovery.md`)
- Prior spec: `docs/specs/2026-12-25-youtube-vods-discovery.md` (active before this revision)
- Review finding: `docs/reports/review-change-590-round-1.report.json` (round 1 fail/revise at confidence 84; F1 high/block, F2 medium/fix, F3/F4 low/fix)
- Glossary and ADRs: existing `CONTEXT.md` vocabulary; ADR 0011 append-only `raw_items` and stable identity rules.

## Change summary

Before scanning playlists, `youtube-vods` discovery loads existing `youtube` / `vod_transcript` identities via the existing latest-raw-items reader and skips candidates already present in BigQuery. This prevents the F1/F2 one-time reprocessing hazard. It also exports the season playlist ids for a direct regression test and strengthens the cross-playlist discovery test. `work()`, row shape, per-video unit identity, legacy multi-video compatibility, and `youtube-vods` `DAILY_WEEKLY_OUTPUT` health config/tests remain unchanged.

## Code touchpoints

### `apps/ingest/src/sources/youtube-vod-source.ts`

- Extend imports with value `readLatestRawItems` from `../bigquery/reader.js` and type `BigQueryClient` from `../bigquery/client.js`.
- Export the production season playlist constant:
  ```ts
  export const YOUTUBE_VOD_PLAYLIST_IDS = [
    "PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR", // 2026 Season
    "PLKlaP0LE8p6Q", // 2027 Season
  ] as const;
  ```
- Add `const EXISTING_VOD_LOOKUP_LIMIT = 100_000;`.
- Export an import-safe helper used by both `main.ts` and tests:
  ```ts
  export const loadExistingYouTubeVodIds = (
    client: BigQueryClient,
  ): Effect.Effect<ReadonlySet<string>, DiscoverError> =>
    readLatestRawItems(client, {
      limit: EXISTING_VOD_LOOKUP_LIMIT,
      slice: {
        contentTypes: ["vod_transcript"],
        sources: ["youtube"],
      },
    }).pipe(
      Effect.map((rows) => new Set(rows.map((row) => row.source_item_id))),
      Effect.mapError(
        (cause) =>
          new DiscoverError({
            cause,
            message: `Failed to load existing YouTube VOD identities: ${cause.message}`,
            source: "youtube-vods",
          }),
      ),
    );
  ```
- Extend `makeYouTubeVodSource` deps with required `existingVideoIds: () => Effect.Effect<ReadonlySet<string>, DiscoverError>`.
- In `discoverItems`, before the playlist loop: `const existingVideoIds = yield* deps.existingVideoIds();`. Inside the page item loop, after the three existing title/on-topic filters, add `if (existingVideoIds.has(item.videoId)) continue;` before pushing the unit. Do not change work, unit metadata shape, or emit order for remaining candidates.
- Update module header comment Discovery line to mention already-ingested identities are skipped.

### `apps/ingest/src/main.ts`

- Import `BigQueryClient` and `BigQueryClientLive` from `./bigquery/client.js`.
- Import `loadExistingYouTubeVodIds`, `YOUTUBE_VOD_PLAYLIST_IDS`, and `makeYouTubeVodSource` from `./sources/youtube-vod-source.js`.
- Build `BigQueryStack` with both services while sharing the client layer:
  ```ts
  const BigQueryStack = Layer.mergeAll(
    BigQueryClientLive,
    BigQueryIngestLive.pipe(Layer.provide(BigQueryClientLive)),
  );
  ```
- In `SourceRegistryLayer`, add `const bqClient = yield* BigQueryClient;` beside `bqIngest`.
- Change the `"youtube-vods"` source factory config:
  - `existingVideoIds: () => loadExistingYouTubeVodIds(bqClient)`.
  - `config.playlistIds: YOUTUBE_VOD_PLAYLIST_IDS` instead of inline literals.
  - Keep `tournaments: []`, `transcript`, `youtube`, and display name unchanged.
- Keep the existing `BigQueryStack` provision and BrowserScraperLive wiring at the source layer boundary.

### `apps/ingest/src/scripts/test-youtube-e2e.ts`

- Add `existingVideoIds: () => Effect.succeed(new Set<string>())` to the manual VOD harness's `makeYouTubeVodSource` deps. This script is a manual single-unit discovery harness and intentionally bypasses the live identity skip; no behavior change to its CLI output.

### `apps/ingest/src/sources/youtube-vod-source.test.ts`

- Update existing source constructions to supply `existingVideoIds` (default `() => Effect.succeed(new Set<string>())` or a shared test helper/factory).
- Add the test cases below, including a `describe("loadExistingYouTubeVodIds")` block with a fake `BigQueryClient` like `apps/ingest/src/bigquery/reader.test.ts`.
- Rewrite the cross-playlist duplicate test with `mockReturnValueOnce` per playlist and call assertions.
- Import and assert `YOUTUBE_VOD_PLAYLIST_IDS`.

### Unchanged files

- `packages/types/src/ingest-status.ts` and `packages/logic/src/ingest-health.test.ts` (`DAILY_WEEKLY_OUTPUT` remains).
- `packages/ingest-framework/src/watermarked-source.ts`.
- `apps/ingest/src/sources/youtube-vod-source.ts` `work()` body and row schema.
- `apps/ingest/src/transform/**`, `apps/ingest/src/bigquery/raw-items.ts` and `reader.ts` implementation.
- `infra/**` and monitoring.

## Data and interface shapes

- `makeYouTubeVodSource` deps gains required `existingVideoIds: () => Effect.Effect<ReadonlySet<string>, DiscoverError>`.
- `loadExistingYouTubeVodIds(client)` uses existing `readLatestRawItems` with `slice: { sources: ["youtube"], contentTypes: ["vod_transcript"] }` and `limit: 100000`; returns a `ReadonlySet<string>` of `source_item_id` values (YouTube video ids). Read/decode failures become `DiscoverError` with `source: "youtube-vods"`.
- `YOUTUBE_VOD_PLAYLIST_IDS` is a readonly tuple of the 2026 and 2027 playlist ids used by `main.ts`.
- Existing discovery behavior is unchanged except candidates whose `videoId` is in the existing-id set are skipped before watermark dedupe/unit emission.
- No BigQuery/Firestore schema, row identity, watermark shape, API, UI, or infra changes. No data migration or out-of-band production write.

## Test cases

Tests are in `apps/ingest/src/sources/youtube-vod-source.test.ts` unless noted. Changed/new behavior cases 10-14 must fail before implementation; prior cases 1-9 are regression guards that must remain green.

1. Existing discovery test: one matching TCG video produces one unit with `id: "vid1"`, correct `playlistId`, and one-video metadata; non-TCG skipped.
2. Existing watermark test: video id in previous watermark is skipped.
3. Existing new-upload test: previous watermark has `vid-old`; playlist has `vid-old` + `vid-new`; only `vid-new` emitted.
4. Existing legacy-chunk-id test: previous watermark has `pl1:0`/`pl1:25`; both current videos emitted as video-id units.
5. Rewritten cross-playlist test (F3): configure `playlistIds: ["pl-a", "pl-b"]`; `getPlaylistItems` returns via `mockReturnValueOnce`: first page `[videoItem("vid-shared")]` for `pl-a`, second page `[videoItem("vid-shared"), videoItem("vid-only-b")]` for `pl-b`. Assert unit ids are `["vid-shared", "vid-only-b"]`, `getPlaylistItems` was called with `("pl-a", undefined)` then `("pl-b", undefined)`, and duplicate `vid-shared` collapsed. Truncating playlist scanning to the first playlist fails this test.
6. Existing work single-video test: one row with stable `row_id: youtube:vod:vid1` and metadata assertions.
7. Existing run-independent row identity test.
8. Existing legacy multi-video work unit batched append test.
9. Existing missing transcript test: a single-video unit with transcript `null` still writes one row with `transcript_text: null` (no prior identity exists in this unit).
10. **New (F1/F2): already-ingested identity skipped with legacy watermark:** `existingVideoIds: () => Effect.succeed(new Set(["vid-old"]))`; config `playlistIds: ["pl1"]`; previous watermark `["pl1:0", "pl1:25"]`; playlist items `[videoItem("vid-old"), videoItem("vid-new")]`. Assert only `vid-new` unit emitted with one-video metadata. Fails before implementation because both are emitted.
11. **New (F1/F2): fail closed on identity lookup failure:** `existingVideoIds: () => Effect.fail(new DiscoverError({ cause: new Error("read failed"), message: "lookup failed", source: "youtube-vods" }))`; mock playlist items; run `Effect.either(source.discover(...))`. Assert Left `DiscoverError` with `message: "lookup failed"`, and `getPlaylistItems` was not called/no units emitted. Fails before implementation (no dependency and it would call playlist).
12. **New (R1-F2): helper loads existing identities:** with fake BigQuery client whose `instance.query` captures query/params and returns a valid `RawItemRow` for source `"youtube"`, content_type `"vod_transcript"`, source_item_id `"vid-existing"`, assert returned set is `Set(["vid-existing"])`; assert `params.ri_sources` equals `["youtube"]`, `params.ri_contentTypes` equals `["vod_transcript"]`, `params.limit === 100000`, and SQL includes the source/content-type filters and latest-row dedupe.
13. **New (R1-F2): helper maps read and decode errors:** fake client rejects query with `new Error("bq down")`; assert `Effect.flip(loadExistingYouTubeVodIds(client))` yields `DiscoverError` whose message includes `"bq down"` and source `"youtube-vods"`. Second fake client resolves a malformed row that fails `RawItemRowSchema` decode (for example `source: "not-a-source"`, matching `reader.test.ts`); assert `Effect.flip(loadExistingYouTubeVodIds(client))` yields `DiscoverError` whose message includes `"Failed to decode rows"` and source `"youtube-vods"`.
14. **New (F4): playlist config guard:** import `YOUTUBE_VOD_PLAYLIST_IDS` without booting main; assert it equals/contains `"PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR"` and `"PLKlaP0LE8p6Q"`. Removing the 2027 id fails this test.
15. Existing `packages/logic/src/ingest-health.test.ts` 8 tests remain green (3/13 healthy, 14 zero-output for `youtube-vods`).

## Verification commands

- `pnpm --filter @pokedojo/ingest exec vitest run src/sources/youtube-vod-source.test.ts` -> 14 tests pass, 0 failures.
- `pnpm --filter @pokedojo/logic exec vitest run src/ingest-health.test.ts` -> 8 tests pass, 0 failures.
- `pnpm --filter @pokedojo/ingest-framework exec vitest run src/watermarked-source.test.ts` -> all tests pass.
- `pnpm --filter @pokedojo/ingest typecheck` -> exit 0.
- `pnpm lint` -> exit 0.
- `pnpm typecheck` -> exit 0.
- `pnpm test` -> exit 0 (all workspace tests pass).
- Post-deploy manual QA (ticket #588): first `youtube-vods` run after deploy writes only new 2027 matching videos and no rows for existing 2026 identities; second run writes zero new rows; `pnpm ops status` reports healthy output; existing transcripts/scenarios remain untouched.

## Docs and generated updates

- Update `apps/ingest/src/sources/youtube-vod-source.ts` header Discovery comment to mention skipping already-ingested identities.
- Add this spec revision; set prior spec `docs/specs/2026-12-25-youtube-vods-discovery.md` frontmatter `status: superseded` after this revision passes; update ticket #588 with spec/check/review records.
- No generated files, glossary terms, ADRs, `docs/INDEX.md`, or infrastructure docs updates required.

## Rollback and stop points

- Partial rollback hazard: reverting only this identity-filter fix commit while commit `38c6962f` (per-video discovery + 2027 playlist) remains deployed reopens F1/F2 because old video ids were never watermarked. Rollback must first pause `youtube-vods` or revert the whole PR to `29947c49`. Full rollback has no data migration; any new 2027 rows appended keep stable identity.
- Stop and return to planning if `BigQueryClient` cannot be provided to the source registry without changing layer composition beyond the planned `BigQueryStack`, if lookup failure handling would fail open, or if existing manual e2e cannot supply the dependency.

## Open gaps

None.
