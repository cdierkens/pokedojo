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

1. **Regulation-mark range filter, min + max.** Wire `regMarkMin` (default `"H"`)
   and add `regMarkMax?: string`. Inputs are normalized (uppercased, single
   letter) and the floor is clamped to Standard — `regMarkMin` below `"H"` is
   treated as `"H"`, so pre-H printings never surface.
2. **Push the range into Firestore, cache per range.** `listStandard({ regMarkMin,
   regMarkMax })` narrows the `where("regulationMark", …)` query so a "only J" cold
   query reads ~hundreds of docs instead of the full ~2.5k pool. Results are cached
   per `(min, max)` key in a FIFO-bounded map (few distinct ranges), so warm queries
   are free and cold queries are narrow. `regulationMark` is a scalar with a
   single-field index, so no composite index is required.
3. **Scope stays Standard (H-on).** The floor is clamped to `"H"`, so the range
   only ever narrows *within* Standard — it never surfaces pre-H printings, even
   when the caller passes `regMarkMin < "H"`.

## Changes

### `packages/logic/src/card-registry/regulation-mark.ts` (new)

```ts
export const STANDARD_REG_MARK = "H";

export function normalizeRegMark(raw: string | undefined): string | undefined; // uppercase + single-letter validate
export function regMarkFloor(raw: string | undefined): string;                 // clamp to >= "H"
```

### `packages/logic/src/card-function/types.ts`

```ts
export interface CardFunctionQuery {
  readonly attributes?: CardFunctionQueryAttributes;
  readonly dexId?: number;
  readonly evolveFrom?: string;
  readonly functions?: readonly { readonly function: string; readonly target?: string }[];
  readonly limit?: number;
  readonly regMarkMax?: string;          // NEW — inclusive ceiling
  readonly regMarkMin?: string;          // default "H"
  readonly text?: string;
  readonly usageArchetype?: string;
}
```

### `packages/db/src/queries/card-function-search-live.ts`

Normalize + clamp at the query boundary, cache per range (FIFO-bounded via the
shared `cacheSet`), and apply the range in the loop:

```ts
const regMarkMin = regMarkFloor(query.regMarkMin);
const regMarkMax = normalizeRegMark(query.regMarkMax);

const standardCardsCache = new Map<string, readonly CardSearchResult[]>();
const getStandardCards = (min, max) => /* cached, listStandard({ regMarkMin: min, regMarkMax: max }) */;

// …inside the candidate loop…
if (!legalNames.has(card.name)) continue;
if (card.regulationMark === null || card.regulationMark < regMarkMin) continue;
if (regMarkMax !== undefined && card.regulationMark > regMarkMax) continue;
```

### `packages/db/src/queries/card-search.ts` + `card-search-firestore.ts`

`listStandard` accepts `{ regMarkMin, regMarkMax }`, clamps/normalizes them, and
pushes the range into `where("regulationMark", ">=", min).where("regulationMark", "<=", max)`.
(`CardSearchOptions.minRegulation` is renamed `regMarkMin` for naming consistency.)

## Test cases

- `regMarkMin: "I"` excludes an H-marked card and keeps an I-marked one.
- `regMarkMax: "I"` excludes a J-marked card, keeps an H-marked one.
- Default (no regMark args) behaves as today (`< "H"` dropped).
- Lowercase `regMarkMin: "i"` / `regMarkMax: "i"` normalize to `"I"`.
- `regMarkMin: "g"` clamps to `"H"` (a G-marked card is excluded).
- `listStandard` cache hits once across two identical attribute-only queries, and
  keys per range (same min, different max → two distinct calls).
- Attribute-only search excludes a pre-H printing of a legal name.

## Out of scope

- Expanding below Standard (Expanded legality).
- A regulation-mark facet UI (folds into the future facet slice).
- Composite indexes (regulation mark is a single-field range; no composite needed).

## Follow-up (2026-12-23 deck builder)

The Workshop deck builder adds a `regulationMark` facet (`h`/`i`/`j`/`none`) for its
builder search and filter panel. See `docs/specs/2026-12-23-deck-builder.md`. Default
Card Search behavior is unchanged; the facet is additive and basic Energy always
matches a regulation-mark selection.
