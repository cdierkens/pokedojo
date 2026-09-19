# Card Search v2 — PR 2: Engine contract — Task Breakdown (Pass 1)

Spec: `docs/specs/2026-09-18-card-search-v2.md` §2.1–2.5 (D5, D8–D13).
Branch: `feat/card-search-v2-engine-contract` (worktree off `origin/main`).

**Status: ✅ implemented in #445 (all 9 tasks). Deviations recorded below.**

## Deviations from the task breakdown
- `attackEnergy` kept as a `FacetSpec` key (Task 3 said drop) — existing tested feature.
- Classification map read via new `CardFunctionQueries.listAll` and cached with the pool (1h TTL) instead of per-candidate `getForCards`; the engine is fully in-memory after retrieval.
- Review finding: pool-only candidates score `dense = 0` (not undefined) when dense retrieval ran, so retrieved cards outrank unretrieved ones.
- `attackCostCount` is "has an attack whose cost count is in range" (`some`), not the card's max.
- Follow-up #446: parser `tilt` is not carried through `m=1` materialization.

Scope guard: contract + legality + facet-only/pool-first path + loader URL
contract. No UI changes (PR 3). `MAX_CANDIDATES` stays for unfiltered text
queries (D8).

---

## Task 1: Defining `FacetSpec`, `FunctionSelector`, `NumericRange` and the new query/response types
**Files:** `packages/logic/src/card-function/types.ts`, `packages/logic/src/card-function/index.ts`
**Behavior:** Add `FacetSpec` (all keys optional; `ReadonlySet` per D5/D9/D10/D11), `NumericRange`, `FunctionSelector`, `CardFunctionSearchResponse`. Replace `CardFunctionQuery` with `{ format; text?; facets?; facetsMaterialized?; usageArchetype?; limit? }` (D12 drops `dexId`/`evolveFrom`/`regMarkMin`/`regMarkMax`/`functions`/`attributes`). `CardFunctionQueryAttributes` is kept **only** as the parser's raw output type for now (renamed usage in Task 3). Type-only; `pnpm --filter @pokedojo/logic typecheck` will fail downstream until Tasks 3–6 — acceptable inside the branch, gated by Task 6.
**Depends on:** none

## Task 2: Implementing pure `matchesFacets(card, spec)` with per-facet tests
**Files:** `packages/logic/src/card-function/facets.ts` (new), `facets.test.ts` (new), `index.ts`
**Behavior:** Pure predicate over a `CardFace`-like input (`category, trainerType, energyType, suffix, types, stage, weaknesses, resistances, hp, retreat, attacks, abilities, setId, rarity`) plus `entries: readonly CardFunctionEntry[]` for `functions`. OR within a facet, AND across; empty spec → true. Normalization per D10/D11: `suffix` lower-cased for `mechanic`; `energyType` `Normal→basic`, `Special→special`; case-insensitive `category`/`stage`/`trainerType`; `attackCostCount` = max attack cost length. `functions` uses selector equality with target-null-matches-any (mirrors live `entryMatches`). Also export `unionFacets(a, b): FacetSpec` (per-key set union; ranges: min=min, max=max; `hasAbility`: `b ?? a`) for D5 merge. One test per key + OR/AND + empty + union.
**Depends on:** Task 1

## Task 3: Making the parser emit `FacetSpec`
**Files:** `packages/db/src/queries/card-function-parser.ts`, `card-function-parser-live.ts`, `card-function-parser-live.test.ts`
**Behavior:** `ParsedCardFunctionQuery` becomes `{ facets: FacetSpec; freeTextForVector: string; tilt: SearchTilt }`. Live parser converts the Gemini `attributes` + `functions` response into `FacetSpec` (`category`→`Set`, `type`→`Set` via `normalizeEnergyType`, `hpMin/hpMax`→`hp` range, `retreatMax`→`retreat.max`, `stage`→`Set`, `attackEnergy` **dropped** (no `FacetSpec` key; folds into `freeTextForVector`), `functions[]`→`Set<FunctionSelector>`). Prompt text unchanged. `explicitCategory` still wins.
**Depends on:** Task 1

## Task 4: Adding a format-scoped legal-pool cache to the search service
**Files:** `packages/db/src/queries/card-function-search-live.ts`, `card-function-search-live.test.ts`
**Behavior:** Replace `getLegalNames`/`getStandardCards(min,max)` with `getLegalPool(format)`: `cards.listStandard({ regMarkMin: FORMAT_RULES[format].regMarkMin })` → filter `isLegalPrinting` → cache `{ byId: Map<docId, CardSearchResult>; names: Set<string> }` per format for the service lifetime. `POPULATED_FORMATS` check → `FormatNotPopulatedError` at the top of `search`. Removes the last inline `"H"`/`regMarkFloor` in search. Tests: non-populated format fails typed; pool cached across two calls (one `listStandard` call).
**Depends on:** Task 1

## Task 5: Rewriting `search` to the new contract (D5, D8, D13)
**Files:** `packages/db/src/queries/card-function-search.ts`, `card-function-search-live.ts`, `card-function-search-live.test.ts`
**Behavior:**
1. Parse only if `facetsMaterialized !== true` and `text` non-empty; parser failure → `parsedFacets = {}` (D13). `effective = unionFacets(parsed.facets, q.facets)`.
2. `hasFacets = effective has any key`. If `hasFacets`: candidates = legal pool filtered by `matchesFacets` (pool-first, D8); dense/sparse still retrieved from `text` for scoring only. Else: existing retrieve-then-filter with `MAX_CANDIDATES`.
3. Facet-only (no text): skip parser/dense/sparse; sort by play rate → reg mark → name (§2.3.4).
4. Dedup `keepLatestPerName`; `totalMatching = deduped.length`; `results = slice(limit)`.
5. Return `{ results, parsedFacets, totalMatching }`. Error type `CardFunctionSearchError | FormatNotPopulatedError`.
Remove `matchesAttributes`, `entryMatches`, `regMark*` handling, `dexId`/`evolveFrom` checks. Tests: `facetsMaterialized` skips parser (0 parse calls); union merge; text+facet returns > candidates-window matches (the under-fill regression); facet-only ordering; `totalMatching` before limit; parser failure degrades.
**Depends on:** Tasks 2, 3, 4

## Task 6: Updating the integration test and `ops cards --search-functions`
**Files:** `packages/db/src/queries/card-function-search.integration.test.ts`, `scripts/commands/cards.ts`
**Behavior:** Integration test mocks pass `format: "standard"` and read `.results`. CLI passes `{ format, limit: 20, text }` using the existing `--format` option and prints `totalMatching` in the footer (`Showing N of M`). Green gate: `pnpm typecheck && pnpm lint && pnpm test`.
**Depends on:** Task 5

## Task 7: Implementing facet URL codec (`parseFacetParams` / `facetsToParams`)
**Files:** `apps/web/app/features/card-search/facet-params.ts` (new), `facet-params.test.ts` (new)
**Behavior:** Pure, bidirectional mapping between `URLSearchParams` and `FacetSpec` per §2.4/D9: `type=Fire,Water`, `fn=lock:item,draw`, `hp=120-` / `hp=-90` / `hp=60-120`, `retreat=-1`, `cost=-2`, `ability=1`, `cat=`, `tt=`, `et=`, `mech=`, `stage=`, `weak=`, `res=`, `set=`, `rarity=`; `m=1` for `facetsMaterialized`; `format` (default `standard`). Unknown values are dropped, not errors. Round-trip tests.
**Depends on:** Task 1

## Task 8: Implementing the loader redirect-on-first-parse contract
**Files:** `apps/web/app/routes/toolbelt.card-search.tsx`
**Behavior:** Loader reads `format`, `q`, facets, `m`. If `q` present and `m` absent → `search({ facetsMaterialized: false, … })`; if `parsedFacets` non-empty → `redirect` to same URL with `unionFacets(parsed, url)` encoded + `m=1`; else fall through with results. Otherwise `search({ facetsMaterialized: true, … })`. `FormatNotPopulatedError` → 422 via `runLoader` errorMap. Loader returns `{ q, format, facets, results, totalMatching }`. **Component unchanged** except it reads `results` from the new shape (chips/dialog are PR 3).
**Depends on:** Tasks 5, 7

## Task 9: Documenting the engine contract
**Files:** `agent-patterns/reading-data.md`, `docs/agents/domain-grounding.md`
**Behavior:** `CardFunctionSearch` row: query requires `format`; facets are hard filters, OR/AND semantics; `parsedFacets`/`totalMatching`; "never pass regulation marks — pass a `Format`". Domain-grounding: mechanic = `suffix` (`ex` only today), `subtypes` unused.
**Depends on:** Task 8

---

## Not in this PR
- UI primitives, chips, dialog (PR 3).
- Removing `MAX_CANDIDATES` for unfiltered text queries (D8 — measure first).
- New parser prompt work (parser already emits functions/targets/attributes).

## Finish
`pnpm typecheck && pnpm lint && pnpm test` → `code-review` (self → sub-agent verdict) → `finishing-branch` → PR `feat: card search v2 engine contract (facets, format, pool-first filtering)`. Live check: `pnpm ops cards --search-functions "fire draw" --format standard` returns Fire-typed draw cards beyond the old 500-candidate window.
