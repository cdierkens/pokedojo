---
title: Newsletter source mix enforcement plan
status: active
date: 2026-12-21
---

# Newsletter source mix enforcement plan

## Source

- Ticket: [#234](https://github.com/cdierkens/pokedojo/issues/234)
- Discovery: `docs/discoveries/2026-12-21-ingest-source-health.md` (candidate 4; committed on this branch with its report)
- Discovery report: `docs/reports/discover-2026-12-21-ingest-source-health.report.json` (committed on this branch)
- Spec: `docs/specs/2026-12-21-newsletter-source-mix.md`
- Brief: None. The ticket and discovery supplied the problem and the settled decisions were confirmed with the human before coding.
- Challenge: `docs/reports/challenge-artifact-plan-2026-12-21-newsletter-source-mix-round-1.report.json` (revise, round 1); round 2 follows the revision.

## Approach and decisions

Enforce the configured source mix deterministically after Gemini's advisory ranking instead of relying on prompt compliance.

- `SOURCE_SELECT_SYSTEM` already states the 40% YouTube cap and the written-source priority, but `selectTopSources` only enforces per-story platform presence. Add an edition-level pure selector `selectSourcesForEdition` that builds each story's base selection, prefers boosted written sources (`tcgplayer`, `pokemoncard`, `pokemon.com`, `limitless`), enforces the max-2-per-creator limit, and trims non-pinned YouTube links to 40% of all links in the edition.
- Count pins toward both limits and preserve pinned highlights in order. Allow overage only for explicit causes: pins, YouTube-only story pools, and single-source stories. Record warnings and `allowedOverage` for those cases.
- Validate the final edition with `validateEditionSourceMix`. `writeEdition` calls `validateEditionOrFail` with the selection's allowed-overage flags and fails with `SourceMixError` when an unexplained violation remains.
- Share one YouTube predicate between selection and validation: normalized `YouTube`/`Twitter` generic labels with creator metadata, `(YouTube)` suffix, and parsed YouTube hostnames after stripping trailing dots.
- Derive creator identity from creator-specific labels, generic labels with `creatorName`, or link URL fallback for unresolved generic labels. Persist legacy YouTube channel metadata through `toRawItemRow` and restore it in `toNewsletterItem` so creator limits work after BigQuery round-trips.
- Creator and YouTube passes iterate to a fixed point with a bounded loop. Enforcement is greedy per pass; cross-story augmenting-path relocation is out of scope.
- **Failure behavior:** when `writeEdition` returns `SourceMixError`, the weekly caller `apps/ingest/src/transform/newsletter/pass-write.ts` maps it to `PassExecutionError`, the write pass fails, and the sink writes no edition and advances no watermark. The transform handler returns HTTP 500 for a failed pipeline, and the `pokedojo-newsletter-weekly` Cloud Scheduler job has `retryConfig` with `retryCount: 3` (60s to 300s backoff), so the weekly run is retried up to three times; a retry draws a fresh Gemini ranking and can still produce a passing edition. After all attempts fail, an operator reruns once the mix is fixed or the fallback is accepted. `SourceMixError` is a defensive fail-closed check: the selector's `allowedOverage` flags should already explain every remaining violation.

User decisions recorded in the spec: the 40% cap covers every link including pins, enforcement is deterministic selection plus a final validator, creator max is 2 counting pins, fallback keeps YouTube-only stories with warnings, and the written priority set is `tcgplayer`, `pokemoncard`, `pokemon.com`, `limitless`.

## Rejected alternatives

- **Prompt tuning only:** already failed in production; the prompt states the cap and approved editions still reached 68% to 92% YouTube.
- **Retry prompt on violation:** non-deterministic and can still fail the same way; a deterministic selector plus validator fixes the mix before calling Gemini's advisory output.
- **Fail without fallback:** a YouTube-only pool would block the weekly edition. Preserve pins and unavoidable YouTube links with warnings instead.
- **Drop pinned highlights over the cap:** violates the pinned-highlight contract. Pins stay in order and may force a documented overage.
- **Global max-flow/relocation solver:** exact relocation across stories is more complex than this ticket requires; greedy fixed-point passes cover the common cases and the limitation is documented.

## Repo facts

- `apps/ingest/src/summarize/write.ts` defined `SOURCE_SELECT_SYSTEM` with the 40% YouTube cap and written-source boosts, while `selectTopSources` enforced only per-story platform presence and pinned ordering.
- `apps/ingest/src/summarize/write.ts` `writeEdition` selected sources through `selectTopSources` and had no post-generation source-mix validation. `SummarizeError` in `apps/ingest/src/summarize/pipeline.ts` carried the other summarize errors.
- `NewsletterItem` carries `source`, optional `sourceLabel`, optional `creatorName`, `url`, `title`, and `publishedAt`. Creator-specific labels (`Channel (YouTube)`, `@handle (Twitter)`) and written platform labels drive creator identity; generic `YouTube`/`Twitter` labels without metadata need URL fallback.
- `apps/ingest/src/adapters/youtube.ts` (legacy path) did not set `creatorName`/`sourceLabel`; `apps/ingest/src/bigquery/schema.ts` `toRawItemRow` dropped them and `toNewsletterItem` did not restore them.
- Approved editions 2026-12-17, 2026-12-10, and 2026-12-03 carried 23/25 (92%), 17/25 (68%), and 21/30 (70%) YouTube links with 0 to 2 written links.
- `apps/ingest/src/summarize/write.test.ts` already covered per-story selection and pins; new edition-level fixture tests can cover source mix without sending email or editing production editions.
- Verification uses `pnpm lint`, `pnpm typecheck`, `pnpm test`, and targeted `apps/ingest` summary/schema tests.

## Slices

### Slice 1: Deterministic edition selection and validation

- **Value:** A YouTube-heavy candidate pool produces an edition at or under the 40% YouTube cap with available written sources included; an unexplained violation fails with `SourceMixError` instead of publishing a skewed edition. Pins and YouTube-only pools keep their documented fallback behavior.
- **Scope:** Add `SourceMixError`, `selectSourcesForEdition`, `validateEditionSourceMix`, and `validateEditionOrFail` in `apps/ingest/src/summarize/write.ts`; add `SourceMixError` to `SummarizeError` in `apps/ingest/src/summarize/pipeline.ts`; wire `writeEdition` through the selector and validator; add fixture tests for YouTube-heavy pools, underrepresented written sources, pins, no-alternative fallback, creator max, exact 40% boundary, URL host parsing, and validator errors. Excludes YouTube adapter/BigQuery metadata persistence.
- **Touches:** `apps/ingest/src/summarize/write.ts`, `apps/ingest/src/summarize/write.test.ts`, `apps/ingest/src/summarize/pipeline.ts`.
- **Acceptance criteria:** Ticket done criteria for deterministic enforcement, written-source inclusion, pins, creator limits, no-alternative fallback, and tests; spec decisions 1-3 and 5-7.
- **Verification:** `pnpm --filter @pokedojo/ingest test -- write`; `pnpm --filter @pokedojo/ingest typecheck`; `pnpm --filter @pokedojo/ingest lint`.
- **Docs updates:** Spec `docs/specs/2026-12-21-newsletter-source-mix.md` records settled policy and interfaces; add Technical Specs row to `docs/INDEX.md`.
- **Depends on:** None.
- **Rollback or stop:** Revert selector/validator changes; prompt selection remains as before. Stop if selection and validator disagree on any fixture or if pin preservation conflicts with the cap.

### Slice 2: Persist creator metadata for creator-limit accuracy

- **Value:** Legacy YouTube items keep their channel identity through BigQuery and into the newsletter item, so the creator limit counts channels rather than collapsing generic `YouTube` items into one creator or dropping metadata.
- **Scope:** Set `creatorName`/`sourceLabel` in the legacy YouTube adapter; persist both fields in `toRawItemRow`; restore them in `toNewsletterItem`; normalize generic `YouTube`/`Twitter` labels with `creatorName`, case-insensitive generic labels, and URL fallback; strip trailing dots from YouTube hostnames; add round-trip and predicate regression tests. Excludes changes to production data or email sending.
- **Touches:** `apps/ingest/src/adapters/youtube.ts`, `apps/ingest/src/bigquery/schema.ts`, `apps/ingest/src/bigquery/schema.test.ts`, `apps/ingest/src/summarize/write.ts`, `apps/ingest/src/summarize/write.test.ts`.
- **Acceptance criteria:** Spec decisions 4 and 6; old BigQuery rows without metadata still decode; creator identity and YouTube fallback behave consistently across selection and validation.
- **Verification:** `pnpm --filter @pokedojo/ingest exec vitest run src/summarize/write.test.ts src/bigquery/schema.test.ts`; `pnpm lint`; `pnpm typecheck`; `pnpm test`.
- **Docs updates:** Update spec decision 4/6 text for metadata persistence and hostname normalization.
- **Depends on:** Slice 1.
- **Rollback or stop:** Revert adapter/schema changes; missing metadata falls back to URL identity. Stop if the BigQuery metadata JSON column rejects the added fields or old rows fail to decode.

## Risks and stop points

- **Legacy rows lack creator metadata:** they fall back to per-URL identity for generic labels instead of collapsing all generic YouTube items into one creator. That preserves item diversity but history prompts still key on raw labels (advisory follow-up).
- **Greedy enforcement:** a cross-story augmenting-path relocation could fix some mixes that per-story swaps miss. The spec documents this limitation and tests cover the required scenarios.
- **Pins can force overage:** pinned highlights are never dropped; the validator allows the matching overage flag and warns. Stop if product wants pins to count differently than decided.
- **No production writes or email:** all verification uses fixtures and dry-run/render test paths.
- **Fresh-run audit:** forced Turbo runs (`TURBO_FORCE=1`) confirmed typecheck 11/11 and the ingest suite 122 files / 1131 tests. The forced full test run hit one unrelated `apps/web/app/lib/site-assets.test.ts` timeout under parallel load; it passes in isolation (13/13) and this branch does not touch web assets.
- **Stale metadata round-trips:** BigQuery `metadata` is a JSON column, so added keys do not require a column migration; old rows decode with optional fields.

## Out of scope

- Editing production newsletter editions or sending email.
- Reworking Gemini prompts or model ranking behavior.
- Cross-story augmenting-path relocation across stories.
- Unifying creator-history counting and label maps across `curate-newsletter.ts`, `pass-write.ts`, `write.ts`, and `schema.ts` (review advisory follow-up).
- Source ingestion health fixes from other candidates in the discovery.
