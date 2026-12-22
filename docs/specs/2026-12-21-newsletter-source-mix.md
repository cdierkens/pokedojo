---
title: Newsletter source mix enforcement
status: implemented
date: 2026-12-21
---

# Newsletter source mix enforcement

**Ticket:** [#234](https://github.com/cdierkens/pokedojo/issues/234)
**Discovery:** `docs/discoveries/2026-12-21-ingest-source-health.md` (candidate 4)
**Date:** 2026-12-21

## Problem

`SOURCE_SELECT_SYSTEM` tells Gemini to keep YouTube under 40% of the edition and to prefer TCGPlayer, PokémonCard.io, Pokémon.com, and Limitless, but `selectTopSources` only enforces per-story platform presence and pinned ordering. Nothing checks the final edition's global mix, so published editions can be mostly YouTube with few or no written links.

## Decisions

1. **Cap scope:** the 40% YouTube cap applies to every link in the edition, including pinned highlights.
2. **Enforcement:** selection is deterministic and edition-aware, followed by a final validator. Gemini ranking remains advisory. If the validator finds a violation that was not an allowed fallback, `writeEdition` fails with `SourceMixError`.
3. **Fallback:** when a story's pool has no non-YouTube alternatives, keep its YouTube links and allow the overage with a warning. Pinned highlights are always preserved in order and never dropped. A story with only one source is not emptied by YouTube trimming. Overall overage is allowed only when forced by pins, YouTube-only stories, or single-source stories; otherwise the validator rejects it. Fewer than 5 links per story is acceptable rather than padding with low-quality links.
4. **Creator limit:** the same creator may appear at most twice across the edition, counting pinned highlights. Skip over-cap supporting picks when alternatives exist; allow overage only when no alternative remains (or pins force it) and warn. Creator identity comes from creator-specific labels (`Channel (YouTube)`, `@handle (Twitter)`, platform labels for written sources); generic `YouTube`/`Twitter` labels without creator metadata fall back to the link URL so unrelated items do not collapse into one creator, while generic labels with `creatorName` derive the creator-specific label. The legacy YouTube adapter populates `creatorName` and `sourceLabel` from the channel title, and `toRawItemRow` persists both fields plus `toNewsletterItem` restores them.
5. **Written sources:** the priority set is `tcgplayer`, `pokemoncard`, `pokemon.com`, and `limitless`. All non-YouTube platforms count toward the 40% balance and can be selected freely. Replacements prefer a platform not already present in the story before applying non-YouTube preference; optional written preference only swaps onto a new platform, while required creator/YouTube fixes fall back to a duplicate platform only when no new-platform candidate exists.
6. **YouTube predicate:** selection and validation share one predicate using a normalized `YouTube` label, `(YouTube)` suffix, or parsed hostname after stripping trailing dots (`youtube.com`/`*.youtube.com`/`youtu.be`/`*.youtu.be`), not raw URL substrings.
7. **Enforcement order:** creator and YouTube passes iterate to a fixed point with a bounded loop, clearing stale creator overage exemptions between passes so a YouTube cleanup that frees an eligible alternative is honored. Replacement preserves story-level YouTube-only unavoidability. Enforcement is greedy per pass; cross-story augmenting-path relocation is out of scope for this pass.

## Interfaces and types

### `SourceMixError`

`Data.TaggedError("SourceMixError")` with `message`, `totalLinks`, `youtubeLinks`, and `violations`. Added to `writeEdition`'s error union and `SummarizeError`.

### `selectSourcesForEdition`

Pure edition-level selector exported from `apps/ingest/src/summarize/write.ts`.

Input per story: `clusterId`, candidate `NewsletterItem[]`, advisory `llmRanked`, and `pinnedUrls`.
Output per story: selected `StorySource[]`, plus edition `warnings` and `allowedOverage` (`youtube` boolean, `creators` label list).

Behavior:

- Build each story's base selection with the existing per-story selection rules (pins first, platform diversity, up to 5).
- Prefer unselected boosted written sources by swapping them into non-pinned non-written slots on a new platform where the creator limit allows.
- Enforce the creator max of 2 across the edition, preserving pins and allowing overage only when no eligible alternative exists. Required creator/YouTube replacements prefer a new platform, then non-YouTube preference within that tier.
- Enforce YouTube <= 40% of all links (`youtubeLinks * 5 <= totalLinks * 2`): swap non-pinned YouTube links for non-YouTube alternatives, then drop excess non-pinned YouTube links. Preserve pins. If the story pool has no non-YouTube candidates, or pins alone force the overage, allow it and warn. Creator and YouTube passes iterate to a fixed point.

### `validateEditionSourceMix`

Pure validator over a final `NewsletterEdition` with optional `allowYouTubeOverage` and `allowCreatorOverage`. Returns structured violations. `validateEditionOrFail` turns those violations into `Effect.fail(SourceMixError)`, and `writeEdition` uses it with the selection's allowed-overage flags.

## Tests

- YouTube-heavy pool is trimmed to the 40% cap with fewer than 5 links allowed.
- Underrepresented boosted written source is included/preferred.
- Pinned highlights remain first and in order, count toward the cap, and are preserved even when they force overage.
- No-alternative YouTube-only fallback succeeds with warnings and survives creator replacement.
- Creator max of 2 is deterministic, counts pins, enforces across creator/YouTube fixed-point passes, prefers new platforms, and uses `creatorName` identity.
- Validator rejects violations unless the matching overage is allowed, allows exactly 40% YouTube, parses hostnames, and `validateEditionOrFail` fails with `SourceMixError`.
- End-to-end `writeEdition` fixtures cover corrected mix and YouTube-only fallback.
