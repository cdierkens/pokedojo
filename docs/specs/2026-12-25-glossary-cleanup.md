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
- Make the Firestore cleanup reproducible with a committed seed reconciliation
  path that deletes stale curated/verified docs and explicit retired IDs while
  preserving hidden extracted and draft docs.
- Preserve pipeline-writable fields on reseed and union TCG and MDX aliases.
- Remove `card-verb` from the refiner prompt, schema, types, and seed path, and
  make the refiner skip retired IDs.
- Reuse the shared glossary MDX frontmatter parser and schema in the seed.
- Correct the Check-Step KO, Lethal, and Regional Championship definitions, and
  retire the stale `concepts.json` and `seed-glossary.js` copies.

## Data Flow

Local curated sources remain `apps/ingest/src/context/tcg-glossary.ts` and
`apps/web/app/content/glossary/*.mdx`. `scripts/lib/glossary-seed.ts` builds the
curated seed set and plans reconciliation, including the retired-ID list in
`apps/ingest/src/context/glossary-hygiene.ts`. `scripts/seed-glossary-firestore.mts`
upserts the curated set and deletes stale curated/verified docs plus retired IDs,
with a `--dry-run` option. TCG entries no longer map `relatedCards` into the
glossary `related` ID array. MDX overlays use the shared frontmatter parser,
union TCG and MDX aliases, and only override frequency or weight when the MDX
frontmatter declares them. Reseeding preserves existing `createdAt`,
`lastRefinedAt`, `frequency`, `sourceRefs`, and `usageContexts`.

The web loader reads Firestore through `GlossaryQueries` and filters to
`minConfidence: "verified"`. `searchGlossary` sorts by name when the query is
empty; non-empty queries keep weighted relevance ranking.

## Verification

- `packages/logic` tests cover alphabetical empty-query ordering, case-insensitive
  name sorting, and the ID tiebreaker.
- `apps/ingest` and `scripts` tests cover the curated glossary contents, removed
  card verbs, retired IDs, overlay merge behavior, reconciliation deletes, and
  related/alias invariants.
- `apps/web` tests cover the loader confidence filter, database `deleteMany`, the
  shared MDX frontmatter parser, and the confidence `where` clause.
- Firestore verification checks live curated count, no draft or extracted docs
  visible, no `card-verb` categories, no retired IDs, and all curated `related`
  IDs resolve.
- `pnpm lint`, `pnpm typecheck`, and `pnpm test`.
