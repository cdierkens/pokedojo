---
title: Ingest source health and newsletter sourcing audit
status: active
date: 2026-12-21
---

# Ingest source health and newsletter sourcing audit

## Goal and constraints

Audit the Oracle's scheduled ingest sources and trace how their output reaches Dojo Dispatch, then rank the next fixes. Scope is existing scheduled sources, Firestore run state, BigQuery `raw_items`, Cloud Scheduler jobs, Cloud Run logs, and the weekly newsletter transform.

Baseline: `main` at `5130e191837cf28c6a548a55ae0d9a475968ae5b` (2026-12-21), with CI run and Release (Production) succeeding for that commit. The audit was read-only except for writing this discovery and its reports. Production reads ran on 2026-12-21 and 2026-12-22 UTC against project `pokemon-496719` and Firestore database `(default)`.

Out of scope: adding new sources, monetization, sending email, editing published editions, and new paid surfaces.

## Signals observed

- Health snapshot: `pnpm ops status` showed 12 healthy, 1 stale, 0 failing, 0 running across 13 tracked sources. The indexer reported 3,244 legal cards, 0 newly classified, 0 unclassified, 2,010 zero-entry, and 5 low-confidence.
- Thirty-day run history (window from 2026-11-22): 506 `ingest_runs` documents across 17 source ids. All daily sources completed 30 of 30 daily runs with zero failed items except three: `pokemon-news` has 51 run documents (27 completed, 24 failed over 4 days), `reddit-posts` has 31 (30 completed, 1 failed on 2026-12-21, recovered the same day), and `youtube-creators` has 30 (29 completed, 1 `completed_with_errors` on 2026-11-26 with 1 failed unit). Weekly `limitless-meta` completed all 4 runs in the window.
- Tracked-source gap: `TRACKED_INGEST_SOURCES` lists 13 ids (`packages/types/src/ingest-status.ts:8-22`), while `ingest_runs` has 30-day runs for 17 sources. The four active sources absent from `pnpm ops status` are `limitless-play-decklists`, `pokegym-articles`, `rss-feeds`, and `youtube-creators`. All four ran 30 times in the last 30 days. `youtube-creators` averaged 524,836 ms per run, processed 23,948 items in 30 days (608 to 985 per day, average 798), and never appeared in health output.
- False stale signal: `limitless-meta` runs weekly on Wednesday at 12:00 UTC (`infra/ingest.ts:751-754`) and last ran 2026-12-16T12:00:56Z. Both status classifiers use a 48-hour threshold (`packages/ingest-framework/src/status.ts:48`, `packages/db/src/queries/ingest-status-firestore.ts:14`), so `pnpm ops status` calls it stale for 5 days of every 7.
- Silent zero-output sources: `twitter` completed 53 consecutive daily runs with 0 items (last nonzero 2026-10-29T08:01:07Z); BigQuery's latest `twitter` row is 2026-10-29. The source header says its scheduler is PAUSED and requires local Chrome (`apps/ingest/src/sources/twitter-source.ts:2-9`), but `pokedojo-twitter-daily` is ENABLED daily (`infra/ingest.ts:871-886`) and logs "Dispatch complete" with 0 items. `youtube-vods` completed 80 consecutive daily runs with 0 items (last nonzero 2026-10-02T08:45:00Z); its latest BigQuery row is 2026-10-02 and its latest `vod_transcript` was published 2026-09-03. Both show healthy because a completed run counts as healthy regardless of output.
- Schedule ordering: daily source runs finish between 08:00 and 13:00 UTC (`infra/ingest.ts` schedules), while the newsletter job runs Thursday at 06:00 UTC (`infra/ingest.ts:845-869`). The newsletter queries `COALESCE(published_at, ingested_at)` for the previous 7 days (`apps/ingest/src/transform/newsletter/pipeline.ts:20-45`, `apps/ingest/src/transform/bq-reader-live.ts:15-20`). Current distinct BigQuery rows published from Wednesday 13:00 UTC to Thursday 06:00 UTC, after the last daily scrape and before the cutoff, numbered 31 in the 2026-12-17 window (26 YouTube, 1 Reddit, 4 Pokémon.com), 36 for 2026-12-10 (31 YouTube, 1 Reddit, 3 Pokémon.com, 1 PokémonCard), 25 for 2026-12-03 (18 YouTube, 5 Reddit, 1 Pokémon.com, 1 Limitless), and 23 for 2026-11-26 (21 YouTube, 2 Reddit). Those items are published inside one edition's window but unscraped at run time; the next window starts at the cutoff, so they fall out of both. YouTube's last scrape before Thursday is Wednesday 08:45 UTC, so its gap is 21.25 hours, not 17.
- Duplicate newsletter execution: Cloud Run request logs show two `Google-Cloud-Scheduler` POSTs to `/transform/newsletter` on 2026-12-17: 06:00:27 UTC for 147.8 s and 06:01:57 UTC for 141.8 s, both HTTP 200. App logs show two starts, `12a1b770` at 06:00:48 and `c6b0dbeb` at 06:01:58, each reading 136 items, and two `Sink wrote 1 docs` entries at 06:02:55 and 06:04:19. Cloud Scheduler logs show two `AttemptFinished` 200 entries. The three other sampled weeks each had one POST. The sink writes unconditionally with `.set` on the edition id (`apps/ingest/src/transform/newsletter/sink.ts:31-56`), so the second run overwrote the first edition.
- PokeBeach date parsing: `parseArticleListing` derives only year and month from the article URL and sets `publishedAt` to `${year}-${month}-01` (`apps/ingest/src/pokebeach/scraper.ts:113-143`, line 136). Tests lock this in (`apps/ingest/src/pokebeach/scraper.test.ts:110-111`). All 15 distinct current December PokeBeach articles, ingested 2026-12-19 through 2026-12-21, have `published_at` 2026-12-01 (25 raw rows including Dec 21 re-ingests), including Las Vegas Regionals articles such as "How I ALMOST Won Las Vegas Regionals With Mega Venusaur". The approved December editions (2026-12-17, 2026-12-10, 2026-12-03) cite zero `pokebeach.com` sources.
- Newsletter link mix: the approved December editions carry 23 of 25 links from YouTube (92%) on 2026-12-17, 17 of 25 (68%) on 2026-12-10, and 21 of 30 (70%) on 2026-12-03. Written links were 0, 2 (TCGplayer, Pokémon.com), and 2 (Limitless, Pokémon.com). The 2026-11-26 sent edition had 15 of 25 YouTube (60%) and 5 written links. The 2026-11-21 edition had 10 of 30 YouTube (33%) and 14 written links, including 4 PokémonCard.io and 3 TCGplayer.
- Source selection rules: `SOURCE_SELECT_SYSTEM` requires non-YouTube picks when YouTube exceeds 40% of total picks and boosts TCGPlayer, PokémonCard.io, Pokémon.com, and Limitless (`apps/ingest/src/summarize/write.ts:244-321`). `selectTopSources` merges LLM picks and enforces per-story platform presence only (`apps/ingest/src/summarize/write.ts:159-238`). Nothing validates the global 40% cap or source mix after generation. Open issue #234 has described the same TCGplayer/PokemonCard link gap since 2026-06-11.
- Source watermark accumulation: `WatermarkContext.run` is documented as "the run that just completed" (`packages/ingest-framework/src/source.ts:56-78`), and the orchestrator passes the current run fetched by `getRun(runId)` (`apps/ingest/src/orchestration/work-orchestrator.ts:37-53`). `createWatermarkedSource` reads `ctx.run.watermark` as the previous watermark (`packages/ingest-framework/src/watermarked-source.ts:118-138`), but new runs are created without a watermark (`packages/ingest-framework/src/source-mutex.ts:128-146`). Observed run documents show only one run of ids per watermark: `pokemoncard-articles` had watermark ids 2 on Dec 16, 1 on Dec 17, 4 on Dec 18, kept 4 on a zero-item Dec 19, reset to 1 on Dec 20, then rediscovered the 4 on Dec 21. On Dec 17 to Dec 21, `pokebeach-articles` held 12, 7, 10, 6, 10 ids; `tcgplayer-articles` held 11, 4, 12, 3, 12; `pokegym-articles` alternated 8 and 2 ids every day (Dec 14 to Dec 21: 8, 2, 8, 2, 8, 2, 8, 2). `youtube-creators` alternated discovered sets of 971 and 627 ids on Dec 18 to Dec 21 (union 1,603) with `watermark.processedIds` equal to that single run's discovered ids each day. Twelve sources use `createWatermarkedSource`. Four sources override or implement `computeWatermark` and also read `ctx.run.watermark` as if it were the previous run: `youtube-community-source.ts:105-120`, `limitless-tournament-source.ts:49`, `pokemon-rules-source.ts:58`, and `limitless-play-decklist-source.ts:265` (override reading `readWatermark(run)` at lines 272, 341, and 383). `limitless-play-decklists` run documents hold only that day's 23 to 35 completed tournament ids (Dec 18 to 21: 35, 33, 35, 35, all dated the run day) across 30 runs, 883 items, and 48,210 ms average run time.
- Browser-context failures: `pokemon-news` failed all 6 attempts (initial run plus 5 retries) on 2026-11-25, 2026-12-06, 2026-12-08, and 2026-12-14 with `DiscoverError: Failed to load https://www.pokemon.com/us/news: StaleContextError`. `apps/ingest/src/browser-scrape.ts:286` maps an Imperva challenge page to `StaleContextError`. Each failed day recovered on the next scheduled run.
- Other source freshness: `pokegym-articles` has 12 distinct articles, latest published 2026-10-23. `rss-feeds` has 23 articles (latest published 2026-11-16) and 535 podcast rows (latest published 2026-12-16), but `podcast` is not in `NEWSLETTER_CONTENT_TYPES` (`apps/ingest/src/transform/newsletter/pipeline.ts:15-22`), so those podcasts never enter the newsletter. Editions after 2026-10-29 have zero x.com links; the 2026-10-29 edition had 10.
- Raw items store: 82,801 total rows and 76,924 distinct identities at audit time, leaving 5,877 superseded rows. Daily compaction completed at 03:00 UTC on Dec 18, 19, 20, and 21 with `duplicates_remaining: 0` and `exact_twin_rows: 0`. After the Dec 21 03:01 compaction, 6,431 rows were appended; they superseded 5,673 older rows and added 204 new duplicates, leaving the 5,877 rows awaiting the next 03:00 run. No exact twins exist.

## Pattern matching

Not applicable. This is an internal ingestion operations audit. No public comparable product exposes comparable source-health thresholds, watermark semantics, or newsletter window behavior. Upstream content sites appeared only as rows in BigQuery and were not treated as product comparables. All candidates are evidence-backed defects or blind spots inside this repository and its production state, so an external comparable audit would not change the ranking.

## Candidates

### 1. Fix PokeBeach publication dates

- **Outcome:** PokeBeach articles carry their real publication day, so articles published mid-month fall inside the correct weekly newsletter window, and tests cover day-level dates.
- **Evidence:** `apps/ingest/src/pokebeach/scraper.ts:113-143` (line 136 sets first of month); `apps/ingest/src/pokebeach/scraper.test.ts:110-111` asserts first-of-month output. All 15 distinct December PokeBeach articles ingested Dec 19 to Dec 21 have `published_at` 2026-12-01, including articles about Las Vegas Regionals. December editions cite zero `pokebeach.com` sources. The newsletter window uses `published_at` (`apps/ingest/src/transform/newsletter/pipeline.ts:29-45`).
- **Impact:** high for newsletter content quality. PokeBeach is a main written source, and its articles after the first days of a month cannot be selected by the weekly 7-day window.
- **Confidence:** high (uncalibrated). Code, tests, production rows, and edition links agree.
- **Effort:** small. The work pass already scrapes each article page, so it can read a date from the page or metadata and override the discovery placeholder. Add fixture tests for several days in a month.
- **Risk:** low. Only PokeBeach row timestamps and related tests change.
- **Reversibility:** reversible.
- **Unknowns:** Whether PokeBeach exposes the day on the listing or only on the article page; whether existing misdated rows should be backfilled or left to compaction.
- **What would change the ranking:** If PokeBeach provides no reliable day anywhere, the fix needs a new parser or accepted month-granularity policy, raising effort slightly. This is still the smallest high-value fix found.

### 2. Restore cumulative source watermarks across runs

- **Outcome:** Each source's watermark carries previously processed ids forward, merged with the current run's succeeded ids, so rotating discovery sets do not re-fetch already processed videos, articles, or posts. Framework tests cover at least three consecutive runs, including an empty or narrowed discovery set, and custom watermark shapes keep their intended refresh windows. Watermark capacity or timestamp pruning is specified so `youtube-creators`' alternating sets (971 and 627 ids, union 1,603) do not exceed the default 1,000-id cap and evict about 603 ids for re-fetch.
- **Evidence:** Contract and implementation disagree (`packages/ingest-framework/src/source.ts:56-78`, `apps/ingest/src/orchestration/work-orchestrator.ts:37-53`, `packages/ingest-framework/src/watermarked-source.ts:118-138`, `packages/ingest-framework/src/source-mutex.ts:128-146`). Run docs show watermarks equal only one run's discovered ids. `pokemoncard-articles` had watermark ids 2, 1, 4, 4 (kept on a zero-item run), 1, 4 from Dec 16 to Dec 21. On Dec 17 to Dec 21, `pokebeach-articles` held 12, 7, 10, 6, 10 ids and `tcgplayer-articles` held 11, 4, 12, 3, 12; `pokegym-articles` alternated 8 and 2. `youtube-creators` processed 627/630 and 970/971 items on alternating days, 23,948 items in 30 days (608 to 985 per day, average 798) with a 524,836 ms average run, mostly repeated fetches and transcript work. Twelve sources use `createWatermarkedSource`; four sources override or implement `computeWatermark` and also read `ctx.run.watermark` as previous (`youtube-community-source.ts:105-120`, `limitless-tournament-source.ts:49`, `pokemon-rules-source.ts:58`, and `limitless-play-decklist-source.ts:265`, which reads `readWatermark(run)` at lines 272, 341, and 383). `limitless-play-decklists` run docs hold only that day's 23 to 35 completed tournament ids (Dec 18 to 21: 35, 33, 35, 35) across 30 runs, 883 items, and 48,210 ms average duration.
- **Impact:** high. It wastes external API calls, transcript fetches, Cloud Tasks units, BQ appends, and run time every day across most content sources, and it distorts `itemsProcessed` as a volume signal.
- **Confidence:** high (uncalibrated). Contract, code, and observed run metadata agree.
- **Effort:** small to medium. Pass the previous completed watermark into `WatermarkContext` and update `createWatermarkedSource`, the four custom `computeWatermark` implementations including the `limitless-play-decklists` override, plus tests. Raise `maxWatermarkIds` or add timestamp-based pruning for `youtube-creators`, and preserve `youtube-community` refresh-window semantics deliberately.
- **Risk:** medium. Accumulating ids changes dedupe behavior; sources that rely on rediscovery for engagement refresh must be handled explicitly, and the default 1,000-id cap is smaller than `youtube-creators`' 1,603-id union across two runs.
- **Reversibility:** reversible.
- **Unknowns:** What the right cap and refresh policy are for `youtube-creators` and `youtube-community`; whether any other custom watermark caller assumes a different previous-run shape; whether any source intentionally relies on re-ingesting same-id items to update content.
- **What would change the ranking:** If more custom sources depend on current-run metadata in incompatible ways, effort rises. If exploring the refresh semantics reveals sources intentionally re-ingest for updates, the fix should become an opt-out watermark option per source.

### 3. Move weekly newsletter generation after the daily source scrapes

- **Outcome:** The Thursday edition runs after that day's source scrapes, reducing the blind spot from 11% to 21% of eligible items to a residual of 1 to 4 items per week (about 0.5% to 2.3%) for items published after Thursday's source scrape and before the run. A test pins the schedule and window math relative to source schedules. If zero gap is required, an overlapping lookback with cross-edition URL dedupe is included in the ticket.
- **Evidence:** Newsletter schedule is Thursday 06:00 UTC (`infra/ingest.ts:845-869`); source schedules run 08:00 to 13:00 UTC, with YouTube at 08:45 and RSS at 13:00. Window query uses `COALESCE(published_at, ingested_at) >= publishedSince` with a 7-day lookback (`apps/ingest/src/transform/newsletter/pipeline.ts:20-45`, `apps/ingest/src/transform/bq-reader-live.ts:15-20`). BigQuery current-distinct counts for Wednesday 13:00 to Thursday 06:00 UTC were 31, 36, 25, and 23 eligible items for the four tested windows. Items published after the last scrape before cutoff are not ingested until after the edition runs and are earlier than the next window's start, so they are missed by both. At a 14:00 UTC schedule with the same run-time-anchored 7-day lookback, current-distinct counts for windows ending Thursday 14:00 show 4/190, 4/176, 4/214, and 1/211 eligible items still missed (about 0.5% to 2.3%).
- **Impact:** medium to high completeness impact. The current blind-spot windows hold 31/191 (16%), 36/175 (21%), 25/215 (12%), and 23/210 (11%) of eligible items on current rows, an 11% to 21% range. A 14:00 UTC run reduces that to about 0.5% to 2.3%, while YouTube's 08:45 scrape makes its current gap larger than the common 13:00 bound.
- **Confidence:** high (uncalibrated). Schedules, query code, and BigQuery distributions agree.
- **Effort:** small for the schedule shift alone. Move the trigger after the last daily source runs (for example 14:00 UTC Thursday), add a schedule/window regression test, and accept or document the residual 1 to 4 items per week. If zero gap is required, add an overlapping lookback with cross-edition URL dedupe in the same ticket, which raises effort to medium.
- **Risk:** low to medium. Moving the trigger changes when the draft is ready (about 8 hours later) and may require updating docs or an operator expectation. Cloud Scheduler job change is infra config, not code. The residual gap remains unless overlap and dedupe ship too.
- **Reversibility:** reversible.
- **Unknowns:** Whether the newsletter must be ready before a fixed Thursday morning deadline; whether a 14:00 UTC run collides with another job; whether the residual 1 to 4 items per week is acceptable or zero-gap overlap and dedupe must ship with the schedule change.
- **What would change the ranking:** If product requires a morning draft, keep 06:00 and add an overlapping lookback with dedupe instead. If zero gap is required, the added dedupe work raises effort and may lower the ranking. If data shows source scrapes regularly finish much later, choose a later hour.

### 4. Enforce newsletter source mix instead of relying on prompt compliance

- **Outcome:** Published newsletter editions honor the configured platform balance, include available written sources when relevant, and fail or retry deterministically when the source-selection output violates the global cap. Tests cover a YouTube-heavy pool and an underrepresented written source.
- **Evidence:** `SOURCE_SELECT_SYSTEM` requires non-YouTube picks above 40% YouTube and boosts TCGPlayer, PokémonCard.io, Pokémon.com, and Limitless (`apps/ingest/src/summarize/write.ts:244-321`), but `selectTopSources` only enforces per-story platform presence and nothing checks global mix (`apps/ingest/src/summarize/write.ts:159-238`). Approved editions 2026-12-17, 2026-12-10, and 2026-12-03 had 92%, 68%, and 70% YouTube links with 0 to 2 written links; BigQuery windows also held eligible Pokémon.com, TCGplayer, PokémonCard, and Limitless rows. Open issue #234 names the same symptom from 2026-06-11.
- **Impact:** high reader impact. The newsletter is the subscriber-facing product, and every December edition is dominated by video links while written analysis is sparse or absent.
- **Confidence:** high (uncalibrated). Prompt rules, post-processing code, edition link counts, and open issue agree.
- **Effort:** medium. Add a deterministic post-selection validator or constrained selection pass, preserve pins and creator limits, add fixtures/tests, and handle cases with genuinely no non-YouTube alternatives.
- **Risk:** low to medium. Over-constraining could force low-quality links if source pools are thin; use explicit fallback behavior and tests.
- **Reversibility:** reversible.
- **Unknowns:** Whether passing source-selection retries through Gemini is acceptable cost; whether the 40% cap should apply to supporting links only or all links; how to treat pinned highlights; relationship to #234 ticket ownership.
- **What would change the ranking:** If the 40% rule was only aspirational, the target should be redefined before enforcing. If PokeBeach is fixed first, more written items enter the pool and makes this easier, raising its priority.

### 5. Make source health reflect schedule and actual output

- **Outcome:** Health status and dashboard cover every scheduled source, use schedule-aware staleness instead of a flat 48-hour threshold, and flag sources whose completed runs produce zero (or stale) rows. A source like weekly `limitless-meta` is healthy between its Wednesday runs, while `twitter` and `youtube-vods` cannot stay quietly green indefinitely.
- **Evidence:** `TRACKED_INGEST_SOURCES` has 13 ids (`packages/types/src/ingest-status.ts:8-22`) while `ingest_runs` has 17 active source ids; missing `limitless-play-decklists`, `pokegym-articles`, `rss-feeds`, `youtube-creators`. Flat 48h thresholds live in `packages/ingest-framework/src/status.ts:48` and `packages/db/src/queries/ingest-status-firestore.ts:14`; `limitless-meta` runs weekly and is marked stale 5 days of 7. Status only examines the latest run (`packages/ingest-framework/src/status.ts:91-116`), so 53 consecutive zero-item runs for `twitter` and 80 for `youtube-vods` read healthy. Alert metrics cover errors, dispatch failures, and compaction (`infra/ingest-monitoring.ts`), not zero output or data freshness. `pokemon-news`'s 4 failed days in 30 are also hidden once the next run succeeds.
- **Impact:** medium to high operational impact. Silent failures and untracked active sources are invisible in the main health command, and a healthy weekly source looks red most of the week.
- **Confidence:** high (uncalibrated). Types list, run history, status code, scheduler output, and BQ freshness agree.
- **Effort:** small to medium. Register missing source ids (or derive from the scheduler registry), add cadence metadata per source and a zero-output/freshness signal based on latest `raw_items` ingest, then cover status and db read paths with tests.
- **Risk:** low. Mostly read-model and threshold logic; keep display semantics clear and include source cadence in alerts to avoid false pages.
- **Reversibility:** reversible.
- **Unknowns:** Whether source cadence should live on source definitions, Pulumi config, or a tracked map; whether zero output should be a health state or an alert only; how to treat intentionally quiet sources such as `tcgdex`.
- **What would change the ranking:** If a zero-output check would page on expected quiet sources without cadence metadata, effort rises. If the web dashboard is the main operator surface, adding `sourceHealth` there raises value.

## Ranking

1. **Fix PokeBeach publication dates:** smallest high-value change; recovers a written source from a concrete parser bug and is covered by a precise test.
2. **Restore cumulative source watermarks:** small framework/contract fix with broad cost, runtime, and data-churn impact across nearly all content sources; slightly higher risk because refresh semantics need care.
3. **Move weekly newsletter generation after daily source scrapes:** small schedule change that cuts the blind spot from 11% to 21% down to about 0.5% to 2.3%; zero-gap completeness needs overlapping lookback plus dedupe.
4. **Enforce newsletter source mix:** directly improves what subscribers read, but needs prompt/post-selection tooling and policy choices; existing issue #234 tracks the outcome.
5. **Make source health reflect schedule and actual output:** restores truthful visibility into silent and untracked sources, but does not by itself restore content or improve the newsletter.

## Duplicates and already-solved work

- Issue #234 (open since 2026-06-11) matches candidate 4 and should be reused or linked rather than duplicated.
- Issue #327 (open) is about transformer watermarks not advancing on failed runs; candidate 2 is the distinct ingest-source watermark loss across runs.
- Issue #172 (open) proposes content-hash deduplication to prevent redundant writes with a pre-write short-circuit; it overlaps candidate 2's redundant re-processing and write-cost symptom. Candidate 2 fixes the root cause (lost previous watermark ids), while #172 would reduce write cost even when rediscovery recurs; coordinate them or evaluate #172 as a complementary guard.
- Issue #116 (open) covers browser-based scraping on Cloud Run; it overlaps the `pokemon-news` stale-context failures and the dormant `twitter` source, but none of the five candidates claim to solve browser infrastructure.
- Issue #231 (open) covers Gemini retry auditing; the newsletter pipeline currently reports `status: completed` for its latest run, so no retry fix is claimed here.
- Earlier newsletter work (#525, #526, #528, #529, #530, #531, #533, #534, #540) shipped publishing, unsubscribe, ops send/resolve, and archive behavior; no existing issue or PR covers PokeBeach's first-of-month date bug, cumulative source watermarks, the Thursday schedule blind spot, overlapping newsletter deliveries, or missing tracked source ids.
- Active discovery `docs/discoveries/2026-12-21-next-quality-pass.md` is a product-quality round; it lists #234 and #231 as out-of-focus ingest issues. This discovery is a separate ingestion/newsletter audit and does not rewrite that dated record.

## Alternatives and non-goals

- **Make the newsletter transform idempotent against overlapping scheduler deliveries:** evidence exists from 2026-12-17 (two concurrent scheduler POSTs, two pipeline runs, two sink writes, last writer wins). It is a distinct reliability fix from the schedule blind spot and can be a follow-up or folded into the candidate 3 ticket if desired. It was not ranked separately because only 1 of 4 sampled weeks showed duplicate delivery.
- **Fix browser-context staleness or replace browser scraping (#116):** `pokemon-news` lost 4 full days in 30 to `StaleContextError` (6 failed attempts per day); `twitter` has been dark since Oct 29. This needs a longer infra decision (context refresh, local runner, or replacement source) and is outside this pass.
- **Triage dormant or untracked sources after health is truthful:** `twitter` (0 items since Oct 29 despite enabled daily job), `youtube-vods` (0 items since Oct 2), `pokegym-articles` (12 articles ever, latest Oct 23), and `rss-feeds` (podcasts ingested but excluded from `NEWSLETTER_CONTENT_TYPES`). Fix or retire them only after cadence and zero-output reporting exists.
- **Add new sources (#198 SixPrizes, #197 Limitless decks/meta):** adding volume before fixing watermarks, dates, and mix would multiply noise.
- **Re-send or rewrite the published December editions:** out of scope and already handled separately.
- **Scheduled email delivery:** the newsletter scheduler only generates drafts; sending remains manual by design (`docs/specs/2026-12-20-newsletter-publishing-and-archive.md`).

## Assumptions and open questions

Assumptions:

- Audit date is 2026-12-21 local; production queries landed on 2026-12-21 and 2026-12-22 UTC. Baseline is `main` at `5130e191` with green Release (Production) and CI.
- BigQuery window counts use current distinct rows. Because compaction deletes superseded earlier versions and several sources re-ingest items, historical first-ingest availability cannot be reconstructed exactly; schedule-gap counts are conservative lower bounds based on publication time.
- The newsletter is expected to be generated from the most recent 7 days of publication dates. If a different editorial window is intended, candidate 3's recommendation changes.
- Firestore production reads used the personal `direnv` environment and returned only counts and anonymized or content-level audit fields; no production writes occurred as part of this audit.

Open questions:

- Which candidates should become backlog tickets?
- For PokeBeach, is the publication day available on the listing or only on the article page, and should old misdated rows be backfilled?
- For watermarks, should the fix preserve `youtube-community`'s 7-day engagement refresh by accumulating timestamped ids, what cap or pruning keeps `youtube-creators`' 1,603-id union from evicting old ids, and do any other sources intentionally re-ingest unchanged ids?
- For scheduling, is 14:00 UTC Thursday acceptable for the draft, is the residual 1 to 4 items per week acceptable, or should zero-gap overlapping lookback and cross-edition dedupe ship with it?
- For source mix, should the 40% YouTube cap cover all links including pinned highlights, and should enforcement be deterministic post-processing, a retry prompt, or both?
- For health, where should source cadence metadata live, and should zero-output be a displayed health state or an alert?
- Should `podcast` be added to `NEWSLETTER_CONTENT_TYPES` or should RSS podcast ingestion be retired from newsletter scope?

## Selection

Human selected all five candidates on 2026-12-22 UTC. Backlog tickets, all on the Main project board as Ready:

- Candidate 1, PokeBeach publication dates: #566 (P1, S)
- Candidate 2, cumulative source watermarks: #568 (P1, M)
- Candidate 3, weekly newsletter generation after daily source scrapes: #565 (P1, S)
- Candidate 4, newsletter source mix: #234 (existing issue updated with discovery context; P1, M)
- Candidate 5, source health schedule and output awareness: #567 (P2, M)
