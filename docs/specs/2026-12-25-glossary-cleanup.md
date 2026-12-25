# Glossary Cleanup

**Status:** Accepted
**Date:** 2026-12-25

## Problem

The live glossary exposes 18 unreviewed LLM draft entries because the loader
requests `minConfidence: "draft"`. It also contains single-card verbs, duplicate
curated entries, alias collisions, dead related-term links, and weight-based
ordering that makes the page hard to scan.

## Scope

- Show only `verified` and `curated` terms in the web loader.
- Sort the empty-query glossary alphabetically by name. Search keeps relevance
  scoring.
- Remove single-card verbs: Boss'd, Iono'd, Judge'd, N'd, Roxanne'd, Research.
- Merge Checkmate into Lethal and merge the duplicate Check-Step KO entries.
- Curate the useful competitive terms: Meta, Matchup, Mirror Match, Regional
  Championship, Day 2, Win-and-In, League Cup, PTCGL, Ladder, Rotation.
- Delete low-value draft terms: ace trainer, deck, lcs, high agency decks, skill
  expressive decks, league battle deck, pokemon league, pult.
- Add missing core terms: Archetype, Top Cut, Swiss, Win Condition, Regulation
  Mark.
- Fix alias collisions and ensure every `related` value on a live curated term
  points to an existing glossary ID.
- Remove known hidden extracted duplicates for retired or curated terms.

## Data Flow

Local curated sources remain `apps/ingest/src/context/tcg-glossary.ts` and
`apps/web/app/content/glossary/*.mdx`. `scripts/seed-glossary-firestore.mts`
maps them into Firestore `glossary` docs. TCG entries no longer map
`relatedCards` into the glossary `related` ID array. MDX overlays merge their
curated definition, discipline, aliases, related IDs, name, frequency, and
weight into a matching TCG entry.

The web loader reads Firestore through `GlossaryQueries` and filters to
`minConfidence: "verified"`. `searchGlossary` sorts by name when the query is
empty; non-empty queries keep weighted relevance ranking.

## Verification

- `packages/logic` tests cover alphabetical empty-query ordering and weighted
  search.
- `apps/ingest` tests cover the curated glossary contents and removed card verbs.
- Firestore verification checks live curated count, no draft or extracted docs
  visible, no `card-verb` categories, and all curated `related` IDs resolve.
- `pnpm lint`, `pnpm typecheck`, and `pnpm test`.
