---
title: Restore youtube-vods discovery across season playlists (review 1 amendment)
status: active
date: 2026-12-25
Supersedes: docs/plans/2026-12-25-youtube-vods-discovery.md
---

# Restore youtube-vods discovery across season playlists (review 1 amendment)

## Ticket

- Issue: [#588](https://github.com/cdierkens/pokedojo/issues/588) "fix(ingest): restore youtube-vods discovery across season playlists".
- Prior plan: `docs/plans/2026-12-25-youtube-vods-discovery.md` (active; approved 2026-12-25).
- Next spec revision: `docs/specs/2026-12-25-youtube-vods-discovery-review-1.md` (this plan supersedes the prior plan only for the deltas below).
- PR: https://github.com/cdierkens/pokedojo/pull/590 on `fix/youtube-vods` at `.worktrees/fix-youtube-vods`.
- Review finding: `docs/reports/review-change-590-round-1.report.json` (round 1 fail/revise, confidence 84).
- Problem: Round 1 multi-lens review accepted F1 high/block and F2 medium/fix. The prior plan accepted a one-time reprocess of already-ingested VODs under the new per-video unit ids. On first deploy, every existing matching video is re-emitted into work:
  - F1: a null transcript fetch still appends a row with `transcript_text: null` for the same identity, and newest-wins reads plus daily compaction replace the prior good transcript.
  - F2: the re-appended row gets a fresh `ingested_at`, so the 09:00 decision-trainer selects old VODs again, regenerates them, and its sink overwrites existing scenario documents, resetting approved status to `draft`.
  - F3: the cross-playlist duplicate test uses one mock response and never proves the second playlist is scanned.
  - F4: removing the 2027 playlist id from `main.ts` leaves all tests green.
- Intended outcome: existing already-ingested `youtube-vods` videos are never reprocessed on deploy; only genuinely new matching videos (the 2027 season uploads) enter work. No existing transcripts or scenario documents can be overwritten by the migration. Both season playlist ids and cross-playlist discovery have regression tests.
- Done criteria:
  - Discovery excludes any candidate video whose identity already exists in BigQuery `raw_items` for `source = "youtube"` and `content_type = "vod_transcript"` before emitting work units.
  - If the existing-identity lookup fails, discovery fails with `DiscoverError` and emits no units (fail closed, never falls back to processing every candidate).
  - F1/F2 are covered by tests showing an existing video is skipped even when the previous watermark contains only legacy chunk ids.
  - Playlist ids live in an import-safe exported constant used by `main.ts`; a test asserts both the 2026 and 2027 season ids.
  - The cross-playlist test uses distinct per-playlist responses, asserts both playlists were queried, and asserts a video unique to the second playlist is discovered.
  - Existing `youtube-vods` output health decision (`DAILY_WEEKLY_OUTPUT`) and its health test remain in force unchanged.
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`, and a fresh multi-lens review pass.

Prior plan scope remains in force except for the deltas in this amendment: per-video unit identity, both 2026 and 2027 playlists, legacy multi-video work compatibility, and `DAILY_WEEKLY_OUTPUT` health config/tests are unchanged.

## Scope and non-goals

In scope:

- Filter discovery candidates against latest existing `vod_transcript` identities read through a new import-safe, tested helper around the existing BigQuery latest-rows reader.
- Inject the existing-identity lookup into the YouTube VOD source and wire it through the BigQuery client in the ingest entrypoint.
- Fail discovery safely when the lookup fails.
- Export the season playlist id list from an import-safe module position used by `main.ts`, and add a regression test.
- Strengthen the cross-playlist discovery test.

Non-goals:

- Changing `work()` row shape, transcript null handling for brand-new videos, or `row_id`.
- Changing decision-trainer, scenario sink, approval state, or transformer watermarks.
- Deleting or rewriting existing BigQuery/Firestore rows.
- Seeding the Firestore watermark out of band.
- Re-fetching or backfilling missing transcripts for previously ingested videos.
- Other zero-output sources or health policies outside `youtube-vods`.

## Behavior and systems model

- **Discovery lookup:** an exported import-safe helper `loadExistingYouTubeVodIds(client)` reads the latest rows for `sources: ["youtube"]`, `contentTypes: ["vod_transcript"]` through `readLatestRawItems` and maps `source_item_id` values to a set of existing video ids. `main.ts` passes `readLatestRawItems` through this helper via the existing `BigQueryClient`; no query construction lives only in the server entrypoint.
- **Filtering:** a candidate that passes the title/on-topic filters is emitted as a work unit only if its `videoId` is absent from both the existing-identity set and the previous watermark. Existing identities are skipped before work, so no old transcript or scenario can be touched.
- **First run after deploy:** the previous watermark still holds only legacy chunk ids (`PL1...:0`, `:25`). Existing 2026 videos are in the latest rows and are skipped by the existing-identity check. The 2027 playlist has new matching videos not in BigQuery, so those are emitted and ingested once. There is no one-time reprocess of old videos.
- **Subsequent runs:** newly ingested 2027 videos now exist in latest rows and in the per-video watermark; both checks skip them. New future uploads have new video ids and pass both checks.
- **Lookup failure:** any BigQuery read/decode failure maps to `DiscoverError`, causing discovery to fail closed with zero work units. The scheduler retries on the next cycle; the source never treats an unreadable identity set as empty.
- **Work path:** `work()` is unchanged. A brand-new video whose transcript is unavailable may still append a single null-transcript row (no prior data exists to overwrite), and failed work units retry as before.
- **Playlist config guard:** `YOUTUBE_VOD_PLAYLIST_IDS` is an exported readonly constant in an import-safe source module. `main.ts` passes it as `playlistIds`; a test asserts it contains the 2026 and 2027 playlist ids. Cross-playlist discovery test proves both ids are queried and that a video only present in the second playlist is emitted.

## Approach and tradeoffs

Chosen approach: make discovery skip identities that already exist in BigQuery latest rows, using the existing `readLatestRawItems` reader through injected source dependencies. This directly prevents both F1 and F2 without touching downstream transformers or scenario status semantics. It requires no out-of-band production Firestore write and remains correct even if the watermark is stale or reset.

Main tradeoffs:

- Adds one bounded BigQuery read per `youtube-vods` discovery. The latest table has 58 rows today; the read uses the existing source/content-type identity slice and a high limit.
- If BigQuery is unavailable at dispatch time, `youtube-vods` discovery fails and retries later. That is safer than processing candidates against an empty identity set and overwriting data.
- Existing videos remain frozen even if upstream metadata changes; this matches watermark semantics and the goal of no reprocessing.
- Exporting playlist ids from the source module is a small coupling, but keeps playlist config import-safe for a direct regression test without booting the server entrypoint.

## Decisions

Settled with the human:

- Prevent old VODs from being reprocessed rather than accepting the one-time re-ingest risk (human; supersedes the earlier accept-one-time-reingest decision after review findings F1/F2).
- Keep the per-video unit id migration and adding the 2027 playlist while keeping 2026 (human, prior plan).

Recorded by the agent (routine/reversible or required to fix findings):

- Use a discovery-time existing-identity check against latest BigQuery rows instead of an out-of-band Firestore watermark seed; it is reproducible, testable, and protects against stale watermarks.
- Fail closed when the identity lookup fails.
- Reuse `readLatestRawItems`/`latestRawItems` and the existing raw identity columns; no new table, schema, or shared query store.
- Extract `loadExistingYouTubeVodIds(client)` in the import-safe source module so query slice, limit, mapping, and error conversion are unit-tested outside the server entrypoint.
- Export `YOUTUBE_VOD_PLAYLIST_IDS` from the YouTube VOD source module and import it in `main.ts` and the test, avoiding a server-booting import.
- Keep `work()` and legacy multi-video unit compatibility unchanged; keep `DAILY_WEEKLY_OUTPUT` health config and test unchanged.

## Rejected alternatives

- **Seed Firestore watermark manually:** rejected because it requires an out-of-band production write before deploy and can be missed; discovery-time skip is self-contained and durable.
- **Only guard null transcripts in `work()`:** rejected because it does not prevent fresh `ingested_at` replay into decision-trainer and scenario overwrite (F2).
- **Preserve original `ingested_at` for re-appended rows:** rejected; still refetches transcripts and reruns downstream work, and source would need extra previous-row state.
- **Remove the 2026 playlist from config:** rejected; loses historical coverage and does not generalise to any playlist with legacy chunk ids.
- **Make playlist ids a server-boot test:** rejected; main.ts starts the server at import time. Export the constant from an import-safe module.

## Repo facts

- `docs/reports/review-change-590-round-1.report.json`: F1 high/block (null transcript overwrite), F2 medium/fix (decision-trainer scenario overwrite from fresh `ingested_at`), F3 low/fix (cross-playlist test), F4 low/fix (playlist config guard).
- `apps/ingest/src/sources/youtube-vod-source.ts`: discovery emits one unit per matching video with `id: item.videoId`; `work()` writes `row_id: youtube:vod:${videoId}` and fresh `ingested_at`; legacy multi-video units remain supported.
- `apps/ingest/src/bigquery/reader.ts`: `readLatestRawItems` returns newest rows per identity over `latestRawItems` with `slice.sources`/`slice.contentTypes` filters.
- `apps/ingest/src/bigquery/raw-items.ts`: `RAW_ITEM_IDENTITY` is `(source_item_id, source, content_type)`; reads order by `ingested_at DESC`; compaction removes superseded rows.
- `apps/ingest/src/main.ts:81,169-179`: BigQuery stack currently provides only `BigQueryIngest` to the source registry; `youtube-vods` config uses inline playlist ids. Both `BigQueryClient` and `BigQueryIngest` can be provided from the stack.
- `apps/ingest/src/youtube/transcript.ts:48-74`: unavailable captions return `Effect.succeed(null)`; `work()` currently appends a null-transcript row.
- `apps/ingest/src/transform/decision-trainer/sink.ts:34-47`: full scenario overwrite with status draft; `pipeline/registry.ts` and `approve-scenarios.ts` show draft/approved state.
- `apps/ingest/src/sources/youtube-vod-source.test.ts`: 6 existing tests plus 3 new tests; cross-playlist test uses one `mockReturnValue` and no call assertions.
- `apps/ingest/src/scripts/test-youtube-e2e.ts`: manual script constructs `makeYouTubeVodSource`; must pass the new dependency.
- Baseline at PR head `38c6962f7bad0afe8aa15876e1e03070a9359350`: targeted tests pass 9/9, 8/8, 13/13; full lint/typecheck/test passed. Round 1 review report is untracked in the worktree.

## Planning lenses

- **Lenses:** data (triggers: discovery against BigQuery `raw_items` identities in `apps/ingest/src/sources/youtube-vod-source.ts`, BigQuery reader/client wiring in `apps/ingest/src/main.ts` and `apps/ingest/src/bigquery/reader.ts`, raw identity/supersede semantics in `raw-items.ts`).
- **Reused pieces:** `readLatestRawItems`/`latestRawItems` at `apps/ingest/src/bigquery/reader.ts` and `raw-items.ts` for existing identity lookup; `BigQueryClient`/`BigQueryClientLive` at `apps/ingest/src/bigquery/client.ts` for wiring; `createWatermarkedSource`/`dedupeUnits` at `packages/ingest-framework/src/watermarked-source.ts` for per-video dedupe; `work()` row shape and existing source/health tests.
- **Missing shared pieces:** `None`. No new store, schema, migration, or queue is needed. The existing raw_items latest reader and injected source dependency cover the lookup; playlist ids are exported from the existing source module.

## Slices

### Slice 1: Skip already-ingested video identities during discovery (F1, F2)

- **Value:** Deploy processes only new 2027 videos; no old transcript or scenario document can be overwritten, and no repeat Gemini calls occur.
- **Scope:** Add injected existing-video-id lookup to `makeYouTubeVodSource`; add exported helper `loadExistingYouTubeVodIds(client)` that queries latest `youtube`/`vod_transcript` identities through `readLatestRawItems` with a bounded limit and maps `source_item_id`; filter discovery candidates by `videoId`; map lookup errors to `DiscoverError`; wire the helper and `BigQueryClient` in `main.ts` and update manual e2e script dependency; add tests.
- **Behavior and failure paths:** Existing identity skipped even when watermark has only legacy chunk ids; lookup failure yields `DiscoverError` and zero units (never treats as empty set); new identity not in BQ/watermark emitted; work failure leaves no row so next run retries; null transcript for a brand-new video still follows existing behavior; playlist API error handling unchanged.
- **Acceptance criteria:**
  - With previous watermark `["pl1:0", "pl1:25"]` and existing ids containing `vid-old`, a playlist containing `vid-old` and `vid-new` emits only `vid-new`.
  - Lookup failure rejects discovery with a `DiscoverError` and does not call `getPlaylistItems`/emit units.
  - `loadExistingYouTubeVodIds` test uses a fake BigQuery client and asserts the generated query slices `sources` to `["youtube"]` and `contentTypes` to `["vod_transcript"]`, maps returned rows by `source_item_id`, and maps read/decode failures to `DiscoverError`.
  - Existing discovery/work tests still pass with empty existing-id set; all 9 prior tests plus new cases pass; health test 8/8 remains green.
  - `main.ts` gives the source `existingVideoIds` backed by `loadExistingYouTubeVodIds(bqClient)`.
- **Verification:** targeted source tests (including helper), `pnpm --filter @pokedojo/ingest typecheck`, `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Docs updates:** source header comment notes existing identities are skipped; plan/spec docs and review report.
- **Depends on:** None.
- **Rollback or stop:** Reverting Slice 1 alone while the per-video discovery/2027 playlist commit `38c6962f` remains deployed reopens F1/F2 (old 2026 video ids were never added to the watermark because the new filter skipped them). A partial rollback must first pause `youtube-vods` or revert the whole PR to `29947c49`. Full rollback restores prior behavior; no schema/data migration. Stop if BigQuery identity read cannot be injected without changing the Source interface beyond the deps object, or if existing manual e2e cannot supply the dependency cleanly.

### Slice 2: Playlist config and cross-playlist regression guards (F3, F4)

- **Value:** Removing a season playlist or truncating playlist scanning fails tests rather than silently regressing.
- **Scope:** Export `YOUTUBE_VOD_PLAYLIST_IDS` (2026 and 2027 ids) from `youtube-vod-source.ts`; use it in `main.ts`; add config assertion test; rewrite duplicate test with `mockReturnValueOnce` distinct items per playlist and call-argument assertions.
- **Behavior and failure paths:** Test proves `getPlaylistItems` called for `pl-a` then `pl-b`; `pl-a` returns `vid-shared`; `pl-b` returns `vid-shared` plus `vid-only-b`; discovered ids are `["vid-shared", "vid-only-b"]`; duplicate shared id collapsed; config test imports constant without booting server and asserts both ids.
- **Acceptance criteria:** Exact test assertions above; removing `PLKlaP0LE8p6Q` from constant fails the config test; truncating playlist loop fails cross-playlist test.
- **Verification:** `pnpm --filter @pokedojo/ingest exec vitest run src/sources/youtube-vod-source.test.ts`; `rg` optional as secondary; `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Docs updates:** None beyond plan/spec; playlist comments remain on constant entries.
- **Depends on:** Slice 1 (same source/test files).
- **Rollback or stop:** Revert Slice 2 only; no data impact. Stop if exporting constant conflicts with repo source-module patterns in a way that requires new config architecture.

## Risks and stop points

- **BQ lookup outage blocks discovery:** fail-closed behavior delays new VOD ingestion until next schedule. This is intentional to protect old data; monitor discovery errors. Stop if retries create repeated run failures without recovery; revisit read error policy with human.
- **Query limit:** latest rows read uses a high limit; at current ~58 rows and low VOD cadence it covers all identities. Stop and reassess if `vod_transcript` count approaches the limit.
- **Existing videos not updated:** old video metadata/transcript corrections are now out of scope; use transcript backfill for explicit repairs. Accepted tradeoff.
- **Existing identities in BQ with null transcripts:** skipped as already ingested; not repaired by this PR. Follow-up candidate.
- **Main wiring/layer duplication:** adding BigQueryClient to source registry must reuse the same client layer; verify typecheck/tests and avoid duplicate client construction.
- **Partial rollback hazard:** reverting only the identity-filter slice while per-video discovery remains deployed reopens F1/F2 because old videos were never watermarked. Rollback must pause `youtube-vods` or revert the whole PR to `29947c49`; never deploy the per-video discovery without the identity filter.
- **Review loop cap:** If fresh multi-lens review finds new block/fix findings, route per review-change; do not merge until pass and user approves.

## Open questions

None.

## Follow-up candidates

- Title: Backfill missing transcripts for existing VOD identities with null transcript rows | Source: round 1 review F1 open question on production null counts.
- Title: Triage remaining zero-output sources after #573 | Source: 2026-12-25 ops status.
