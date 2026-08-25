# Card Function Search — regulation-mark range filter + standard-list cache

**Status:** Draft
**Date:** 2026-08-25
**Supersedes/extends:** `2026-08-25-card-function-search-type-and-energy-cost.md`

## Problem

Two gaps in the search service:

1. **`regMarkMin` is declared but not wired.** `CardFunctionQuery.regMarkMin`
   (`types.ts:57`, documented "default H") is never read — the search hardcodes
   the Standard floor at `card-function-search-live.ts:184`:
   `if (card.regulationMark === null || card.regulationMark < "H") continue;`.
   There is no `regMarkMax`, so "only I/J cards" or "pre-rotation (H–I)" cannot be
   expressed.
2. **Attribute-only queries re-scan Firestore.** `listStandard()` reads every
   H-on card on each attribute-only/facet query, unlike the already-cached
   `getLegalNames` / `getPlayRates`.

## Decisions

1. **Regulation-mark range filter, min + max.** Wire `regMarkMin` (default `"H"`,
   unchanged) and add `regMarkMax?: string`. Both are applied client-side as a
   scalar range over the candidate cards.
2. **Cache the standard card list.** Cache `listStandard()` once per service
   instance (mirroring `getLegalNames`), and apply the regMark range client-side
   over that cached list. No per-range cache keys, no Firestore index changes —
   regulation mark is a scalar string and a single-field range needs no composite
   index anyway.
3. **Push the range into Firestore, cache per range.** `listStandard({ regMarkMin,
   regMarkMax })` narrows the `where("regulationMark", …)` query so a "only J" cold
   query reads ~hundreds of docs instead of the full ~2.5k pool. Results are cached
   per `(min, max)` key (a small map — ranges are few), so warm queries are free and
   cold queries are narrow. `regulationMark` is a scalar with a single-field index,
   so no composite index is required.
4. **Scope stays Standard (H-on).** Setting `regMarkMin < "H"` does not surface
   pre-H cards: candidates still come from the H-on pool (function/sparse/dense
   lookup + `listStandard`). The range is for narrowing *within* Standard.

## Changes

### `packages/logic/src/card-function/types.ts`

```ts
export interface CardFunctionQuery {
  readonly attributes?: CardFunctionQueryAttributes;
  readonly dexId?: number;
  readonly evolveFrom?: string;
  readonly functions?: readonly { readonly function: string; readonly target?: string }[];
  readonly limit?: number;
  readonly regMarkMin?: string;          // default "H"
  readonly regMarkMax?: string;          // NEW — inclusive ceiling
  readonly text?: string;
  readonly usageArchetype?: string;
}
```

### `packages/db/src/queries/card-function-search-live.ts`

Cache the standard card list next to `getLegalNames`/`getPlayRates`:

```ts
let standardCardsCache: readonly CardSearchResult[] | null = null;
const getStandardCards = (): Effect.Effect<readonly CardSearchResult[], CardSearchQueryError> =>
  Effect.gen(function* () {
    if (standardCardsCache !== null) return standardCardsCache;
    const cards0 = yield* cards.listStandard();
    standardCardsCache = cards0;
    return cards0;
  });
```

Attribute-only branch uses the cache instead of `cards.listStandard()` directly.

Wire the range into the loop (replacing the hardcoded floor):

```ts
const regMarkMin = query.regMarkMin ?? "H";
// …inside the candidate loop…
if (!legalNames.has(card.name)) continue;
if (card.regulationMark === null || card.regulationMark < regMarkMin) continue;
if (query.regMarkMax !== undefined && card.regulationMark > query.regMarkMax) continue;
```

## Test cases

- `search({ attributes: { type: "water" } })` with `regMarkMin: "I"` excludes an
  H-marked Water card and keeps an I-marked one.
- `regMarkMax: "I"` excludes a J-marked card, keeps an H-marked one.
- Default (no regMark args) behaves as today (`< "H"` dropped).
- `listStandard` cache is hit once across two attribute-only queries (assert the
  fake's `listStandard` call count).

## Out of scope

- Expanding below Standard (Expanded legality).
- A regulation-mark facet UI (folds into the future facet slice).
- Composite indexes (regulation mark is a single-field range; no composite needed).
