---
title: Newsletter source mix enforcement
status: implemented
date: 2026-12-21
---

# Newsletter source mix enforcement

**Ticket:** [#234](https://github.com/cdierkens/pokedojo/issues/234)
**Plan:** `docs/plans/2026-12-21-newsletter-source-mix.md`
**Discovery:** `docs/discoveries/2026-12-21-ingest-source-health.md` (candidate 4)
**Discovery report:** `docs/reports/discover-2026-12-21-ingest-source-health.report.json`
**Review:** `docs/reports/review-change-571-round-3.report.json` (PR #571)
**Challenge:** `docs/reports/challenge-artifact-plan-2026-12-21-newsletter-source-mix-round-3.report.json` (plan, pass round 3); `docs/reports/challenge-artifact-spec-2026-12-21-newsletter-source-mix-round-3.report.json` (spec, pass round 3)
**Date:** 2026-12-21

## Problem

`SOURCE_SELECT_SYSTEM` tells Gemini to keep YouTube under 40% of the edition and to prefer TCGPlayer, PokémonCard.io, Pokémon.com, and Limitless, but `selectTopSources` only enforces per-story platform presence and pinned ordering. Nothing checks the final edition's global mix, so published editions can be mostly YouTube with few or no written links.

## Decisions

1. **Cap scope:** the 40% YouTube cap applies to every link in the edition, including pinned highlights.
2. **Enforcement:** selection is deterministic and edition-aware, followed by a final validator. Gemini ranking remains advisory. If the validator finds a violation that was not an allowed fallback, `writeEdition` fails with `SourceMixError`.
3. **Fallback:** when a story's pool has no non-YouTube alternatives, keep its YouTube links and allow the overage with a warning. Pinned highlights are always preserved in order and never dropped. A story with only one source is not emptied by YouTube trimming. Overall overage is allowed only when forced by pins, YouTube-only stories, or single-source stories; otherwise the validator rejects it. Fewer than 5 links per story is acceptable rather than padding with low-quality links.
4. **Creator limit:** the same creator may appear at most twice across the edition, counting pinned highlights. This limit applies to every creator identity, including written platforms: a written platform label is its own creator identity, so no platform contributes more than two links. Skip over-cap supporting picks when alternatives exist; allow overage only when no alternative remains (or pins force it) and warn. Creator identity comes from creator-specific labels (`Channel (YouTube)`, `@handle (Twitter)`, platform labels for written sources); generic `YouTube`/`Twitter` labels without creator metadata fall back to `${label}:${url}` so unrelated items do not collapse into one creator, while generic labels with `creatorName` derive the creator-specific label. The legacy YouTube adapter populates `creatorName` and `sourceLabel` from the channel title, and `toRawItemRow` persists both fields plus `toNewsletterItem` restores them.
5. **Written sources:** the priority set is `tcgplayer`, `pokemoncard`, `pokemon.com`, and `limitless`. All non-YouTube platforms count toward the 40% balance and are not subject to the YouTube cap ("selected freely" refers to that cap, not to an exemption from the creator limit). Replacements prefer a platform not already present in the story before applying non-YouTube preference; optional written preference only swaps onto a new platform, while required creator/YouTube fixes fall back to a duplicate platform only when no new-platform candidate exists.
6. **YouTube predicate:** selection and validation share one predicate using a normalized `YouTube` label, `(YouTube)` suffix, or parsed hostname after stripping trailing dots (`youtube.com`/`*.youtube.com`/`youtu.be`/`*.youtu.be`), not raw URL substrings.
7. **Enforcement order:** creator and YouTube passes iterate to a fixed point with a bounded loop, clearing stale creator overage exemptions between passes so a YouTube cleanup that frees an eligible alternative is honored. Replacement preserves story-level YouTube-only unavoidability. Enforcement is greedy per pass; cross-story augmenting-path relocation is out of scope for this pass.

## Interfaces and types

### `SourceMixError`

`Data.TaggedError("SourceMixError")` with `message`, `totalLinks`, `youtubeLinks`, and `violations`. Added to `writeEdition`'s error union and `SummarizeError`.

### `selectSourcesForEdition`

Pure edition-level selector exported from `apps/ingest/src/summarize/write.ts`.

Input per story: `clusterId`, candidate `NewsletterItem[]`, advisory `llmRanked`, and `pinnedUrls`.
Output per story: selected `StorySource[]`, plus edition `warnings` and `allowedOverage` (`youtube` boolean, `creators` list of creator identity keys). A creator identity key is a creator-specific label (for example `Channel (YouTube)` or `TCGPlayer`) or `${genericLabel}:${url}` for a generic label without metadata; it is the same key used by the creator limit and the validator.

Behavior:

- Build each story's base selection with the existing per-story selection rules (pins first, platform diversity, up to 5).
- Prefer unselected boosted written sources by swapping them into non-pinned non-written slots on a new platform where the creator limit allows.
- Enforce the creator max of 2 across the edition, preserving pins and allowing overage only when no eligible alternative exists. Required creator/YouTube replacements prefer a new platform, then non-YouTube preference within that tier.
- Enforce YouTube <= 40% of all links (`youtubeLinks * 5 <= totalLinks * 2`): swap non-pinned YouTube links for non-YouTube alternatives, then drop excess non-pinned YouTube links. Preserve pins. If the story pool has no non-YouTube candidates, or pins alone force the overage, allow it and warn. Creator and YouTube passes iterate to a fixed point.

### `validateEditionSourceMix`

Pure validator over a final `NewsletterEdition` with optional `allowYouTubeOverage` and `allowCreatorOverage`. Returns structured violations. `validateEditionOrFail` turns those violations into `Effect.fail(SourceMixError)`, and `writeEdition` uses it with the selection's allowed-overage flags.

## Touchpoints

- `apps/ingest/src/summarize/write.ts`: `SOURCE_LABELS`, `selectSourcesForEdition`, `selectTopSources`, `sourceMixErrorForEdition`, `validateEditionOrFail`, `validateEditionSourceMix`, `SourceMixError`, shared YouTube predicate, creator identity, fixed-point enforcement, and the `writeEdition` selection/validation wiring.
- `apps/ingest/src/summarize/pipeline.ts`: `SourceMixError` added to `SummarizeError`.
- `apps/ingest/src/adapters/youtube.ts`: legacy adapter sets `creatorName` and `sourceLabel`.
- `apps/ingest/src/bigquery/schema.ts`: `toRawItemRow` persists `creatorName`/`sourceLabel`; `toNewsletterItem` restores them.
- `apps/ingest/src/summarize/write.test.ts` and `apps/ingest/src/bigquery/schema.test.ts`: fixture and round-trip tests.
- `docs/plans/2026-12-21-newsletter-source-mix.md`, `docs/INDEX.md`: plan and spec index row.

## Tests

`apps/ingest/src/summarize/write.test.ts`:

- `selectSourcesForEdition > caps a YouTube-heavy pool at 40% and keeps written sources`: result satisfies `youtube * 5 <= total * 2`, includes the written source, and may have fewer than 5 links.
- `selectSourcesForEdition > prefers an underrepresented boosted written source`: the boosted written item replaces an eligible non-written pick on a new platform.
- `selectSourcesForEdition > preserves pinned highlights in order and counts them toward the cap`: pinned URLs stay first and in input order and appear in the cap totals.
- `selectSourcesForEdition > preserves pinned highlights even when pins alone exceed the cap`: pins are kept and `allowedOverage.youtube` is true with a warning.
- `selectSourcesForEdition > allows a YouTube-only pool with a warning instead of failing`: the story keeps its links, `allowedOverage.youtube` is true, and a warning is recorded.
- `selectSourcesForEdition > enforces the creator limit across stories including pinned highlights`: no creator identity exceeds 2 unless listed in `allowedOverage.creators`.
- `selectSourcesForEdition > allows creator overage only when no alternative creator exists`: overage is flagged only for the unavoidable creator.
- `selectSourcesForEdition > keeps a YouTube-only story intact when another story has written alternatives`: the written alternative is taken from the story that has it.
- `selectSourcesForEdition > does not break per-story platform diversity with a duplicate-platform swap`: replacement prefers a new platform in the story.
- `selectSourcesForEdition > treats a non-YouTube source with a YouTube URL consistently`: URL hostname drives the YouTube classification.
- `selectSourcesForEdition > keeps all five links in a YouTube-only story after a creator replacement`: fallback never empties the story.
- `selectSourcesForEdition > reruns creator enforcement after YouTube cleanup frees a replacement`: fixed-point rerun removes a stale creator overage.
- `selectSourcesForEdition > prefers a new-platform YouTube candidate for a creator fix`: required replacements prefer new platforms.
- `selectSourcesForEdition > uses creatorName for unlabeled YouTube creator identity`: identity derives `Channel (YouTube)`.
- `selectSourcesForEdition > does not treat non-YouTube hostnames containing youtube.com as YouTube`: `notyoutube.com` is not YouTube.
- `selectSourcesForEdition > allows exactly 40% YouTube links`: the boundary `youtube * 5 === total * 2` is allowed.
- `selectSourcesForEdition > uses creatorName when a generic sourceLabel is present`: generic `Twitter` plus `creatorName` derives `@handle (Twitter)`.
- `selectSourcesForEdition > does not collapse lowercase generic creator labels into one creator`: lowercase generic labels use per-URL identity.
- `selectSourcesForEdition > does not treat a mid-label (YouTube) substring as YouTube`: `Interview (YouTube) Drama` with a non-YouTube URL is not YouTube.
- `selectSourcesForEdition > detects trailing-dot YouTube hostnames`: `youtube.com.` and `youtu.be.` are YouTube.
- `validateEditionSourceMix > reports a YouTube cap violation when overage is not allowed` and `... when a non-YouTube source links to YouTube`: structured `youtube-cap` violations.
- `validateEditionSourceMix > reports a creator limit violation when overage is not allowed`: structured `creator-limit` violation.
- `validateEditionSourceMix > builds a SourceMixError when violations remain`: `sourceMixErrorForEdition` carries message, totals, and violation messages.
- `validateEditionSourceMix > does not report a violation for a non-YouTube hostname containing youtube.com`, `> allows exactly 40% YouTube links`, `> does not report a violation for a mid-label (YouTube) substring`, `> reports a YouTube cap violation for trailing-dot YouTube hostnames`: predicate parity with the selector.
- `validateEditionSourceMix > fails through validateEditionOrFail with SourceMixError`: the fail-closed Effect path returns the tagged error.
- `writeEdition source mix > corrects a YouTube-heavy fixture selection and includes a written source` and `> passes through a YouTube-only fixture with a warning`: end-to-end fixture covered by `makeTestGeminiService`; no email and no production edition writes.
- `writeEdition source mix > preserves pinned highlights through source mix enforcement`: pinned highlight stays first and in the story.

`apps/ingest/src/bigquery/schema.test.ts`:

- `toRawItemRow` persists `creatorName` and `sourceLabel`, and `toNewsletterItem` restores them; rows without metadata still decode.

Integration boundary: `writeEdition`'s fail-closed call is defensively unreachable while the selector's `allowedOverage` flags explain remaining violations, so there is no fixture that can drive it to `SourceMixError` without mocking the selector itself. The error construction and Effect failure are covered directly by `builds a SourceMixError when violations remain` and `fails through validateEditionOrFail with SourceMixError`, and the selector/validator parity is covered by the 2,000-case and 20,000-case randomized probes recorded in the review reports.

## Verification

From the worktree root:

- `pnpm --filter @pokedojo/ingest test -- write`: 2 files, 73 tests pass (this filter also matches `append-writer.test.ts`, so it is not the count for the two source-mix files).
- `pnpm --filter @pokedojo/ingest exec vitest run src/summarize/write.test.ts src/bigquery/schema.test.ts`: 2 files, 89 tests pass (69 in `write.test.ts`, 20 in `schema.test.ts`).
- `TURBO_FORCE=1 pnpm typecheck`: 11/11 packages pass with no cache replay.
- `TURBO_FORCE=1 pnpm test`: load-sensitive and not a stable signal. Forced samples each timed out a different unrelated suite under parallel load (`apps/web/app/lib/site-assets.test.ts`, then an ingest transform handler test); every package passes when run alone: `@pokedojo/ingest` 122 files / 1131 tests, `web` 78 files / 681 tests, and `site-assets.test.ts` 13/13. Use `pnpm test` (CI green at the head) plus isolated package runs as the stable evidence.
- `pnpm lint`: 9 lint tasks pass (`--fix` may rewrite files; commit any rewrite).
- Manual QA dry-run: the `writeEdition source mix` fixtures exercise the dry-run/render path against a YouTube-heavy pool and a YouTube-only pool. Inspecting the resulting mix is `pnpm --filter @pokedojo/ingest test -- write`; no email is sent and no production edition is modified.

## Open gaps

- Ticket #234's Manual QA checkbox is still unchecked. The fixture tests cover the same dry-run path programmatically; a human may still inspect the rendered mix and tick it.
- The creator limit applying to written platform labels (at most 2 links from one platform per edition) is settled here in decision 4 but is a policy choice worth explicit human confirmation.
- Cross-story augmenting-path relocation is out of scope per decision 7; the greedy limitation is documented rather than solved.
- Shared creator identity/label mapping across `write.ts`, `schema.ts`, `curate-newsletter.ts`, and `pass-write.ts` remains a review advisory for a follow-up.

## Docs updates

- `docs/INDEX.md`: Technical Specs row for this spec.
- `docs/plans/2026-12-21-newsletter-source-mix.md`: plan for the change.
- No glossary term or ADR changes: the policy is edition-local and fully described here.

## Compatibility and migration

- No Firestore or BigQuery schema change. `toRawItemRow` adds keys inside the existing `metadata` JSON column; old rows without them still decode because `creatorName`/`sourceLabel` are optional.
- Old rows with generic labels fall back to per-URL creator identity, which is less strict than a creator-specific label but never merges unrelated items.
- `SourceMixError` is a new member of `SummarizeError`; callers that exhaustively match the union must handle it (the newsletter pass-write maps any write error to `PassExecutionError`).
- Prompt ranking is unchanged; the deterministic selector only post-processes its picks.

## Rollback

- Revert the branch commits. No data migration is needed: stored editions and raw items are untouched by the selector, and the extra metadata keys are ignored by old readers.
- Prompt-only selection returns if the branch is reverted; editions may again exceed the YouTube cap, which is the pre-existing behavior.
- The creator-history platform-label divergence is unchanged by a rollback (it predates this branch).
