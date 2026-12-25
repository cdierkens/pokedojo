---
title: Streamline deck builder search (review fix round 1)
status: superseded
date: 2026-12-25
Supersedes: docs/specs/2026-12-25-deck-builder-search.md
---

# Streamline deck builder search (review fix round 1)

## Source

- Ticket: [#587](https://github.com/cdierkens/pokedojo/issues/587) `feat(web): streamline deck builder search`
- Plan: `docs/plans/2026-12-25-deck-builder-search.md` (active; approved 2026-12-25; plan check round 3 pass/proceed 90)
- Prior spec: `docs/specs/2026-12-25-deck-builder-search.md` (active; spec check round 3 pass/proceed 90)
- Review: `docs/reports/review-change-587-deck-builder-search-round-1.report.json` (revise at confidence 90)
- Accepted findings this revision: B1, B2, A1, A2, A3, T1, T2, T3, T4, T5, T6, T7, T8. Advisory accepted without code change: A5. Rejected: A4 (Combobox contract expansion beyond the approved spec).
- All accepted findings stay inside the approved plan and spec behavior and scope; no new product behavior or scope decision is introduced.

Everything in the prior spec stays in force except the deltas below.

## Change summary

- **B1:** Combobox gains an explicit `onSubmit` contract; pressing Enter with no active option (including with suggestions open) runs the explicit builder search once. Component and E2E tests press Enter instead of masking the bug by closing suggestions with Escape before clicking Search.
- **B2:** `toCardFace` moves to a neutral `card-face.ts` module imported by both builder search and function search; the Cards-only builder search module no longer statically imports `card-function-search-live`.
- **A1+A2:** Shared `search-api.ts` defines Effect Schemas and derived types for both API envelopes, shared headers/disabled envelope, URL building, and one Effect request program; `runSearch` and `loadMore` use that single request path, and client decoding uses `Schema.decodeUnknown` instead of hand-written guards. Card names decoding uses the same schema module.
- **A3:** Literal matching exposes prepared query/card representations; `CardBuilderSearch` normalizes query tokens and each card's fields once per request, reuses prepared cards for near fallback, and precomputes exact-match flags before sorting.
- **T1-T8:** Tests lock post-resolution name caching, Show-more retry offset and submitted facets, malformed/network analytics and aborted-attempt suppression, 5-character typo threshold, page abort/loading/error reset visibility, near-tier ordering/paging tie-breakers, and Combobox ArrowUp/loading spinner/folded selections.
- **A5 accepted advisory:** preserve the names-only route contract (`string[]`); client normalization over the small ~3.5k-name list remains accepted for now. Revisit only if profiling shows input lag.

## Code touchpoints

### `packages/ui/src/components/Combobox.tsx`

- Add `readonly onSubmit?: () => void` to `ComboboxProps`.
- Render the input through an inner component inside `ComboBox` that consumes `ComboBoxStateContext` (import `useContext` from React and `ComboBoxStateContext` from `react-aria-components`). Add an input `onKeyDown` handler for Enter:
  - If `onSubmit === undefined`, do nothing special.
  - If `state?.isOpen === true && state.selectionManager.focusedKey !== null`, return without preventing default so React Aria selects the active option and `onSelectionChange` calls `onSelect`.
  - Otherwise call `event.preventDefault()`, close the listbox (`state?.close()`), and invoke `onSubmit()`. This covers both open-with-no-active-option and closed-listbox Enter without relying on implicit form submission.
- Preserve all existing props, loading spinner, empty message, pass-through `defaultFilter`, and selection behavior. Update the story if useful; tests cover `onSubmit`.

### `apps/web/app/features/workshop/builder/search-api.ts` (new, shared client/server-safe)

- Define Effect Schemas at module scope:
  - `CardPrintingInfoSchema` with `addable` boolean, nullable `collectorNumber`/`liveCode`/`ref` (`CardReferenceSchema`)/`setReleaseDate`, optional `unaddableReason` literal (`missing-live-code`, `missing-collector-number`, `unsupported-collector-number`).
  - `MatchedArchetypeSchema` (`archetype` string, `inclusion` number); `CardFunctionResultSchema`: `card: CardFaceSchema` (from `@pokedojo/types`), `cardId`, nullable `category`, `matchedArchetypes` array, `matchedEntries` array of `CardFunctionEntrySchema`, `name`, `playRate`, `printing`, nullable `regulationMark`, `score`, `setName`, nullable `stage`, nullable `types` string array.
  - `CardSearchApiSuccessSchema`: `didYouMean` string array, `matchKind` literal (`literal`/`near`), `mode` literal `cards`, `ok` literal `true`, `results` array of `CardFunctionResultSchema`, `textFacetsParams` string, `totalMatching` number.
  - `CardSearchApiErrorSchema`: `error` struct with `code` literal (`disabled`/`invalid`/`unavailable`) and `message` string, `ok` literal `false`.
  - `CardSearchApiResponseSchema = Schema.Union(CardSearchApiSuccessSchema, CardSearchApiErrorSchema)`.
  - `CardNamesApiSuccessSchema` (`names` string array, `ok` true), `CardNamesApiErrorSchema` (`error` code literal `disabled`/`unavailable`, message, `ok` false), `CardNamesApiResponseSchema = Schema.Union(...)`.
- Export derived types `CardSearchApiResponse`, `CardSearchApiSuccess`, `CardNamesApiResponse`.
- Export `SEARCH_RESPONSE_HEADERS = { "Cache-Control": "no-store" } as const`, `searchDisabledEnvelope()` returning the shared disabled error envelope, `BUILDER_SEARCH_ERROR_MESSAGE = "Card search is unavailable right now. Try again."`.
- Export `BuilderSearchSnapshot { readonly facets: FacetSpec; readonly q: string }`, `buildBuilderSearchPath(snapshot, offset)` using `facetsToParams` plus `mode=cards`, `limit=10`, `offset`, optional `q`, sorted params.
- Export `BuilderSearchRequestOutcome = { _tag: "ok"; response: CardSearchApiSuccess } | { _tag: "disabled" } | { _tag: "error" }` and `requestBuilderSearch(snapshot, offset, signal): Effect.Effect<BuilderSearchRequestOutcome>`:
  - `Effect.tryPromise({ try: async () => fetch(buildBuilderSearchPath(snapshot, offset), { signal }).then(... return response.ok ? response.json() : null), catch: () => null })`
  - `Effect.flatMap((body) => Schema.decodeUnknown(CardSearchApiResponseSchema)(body))`
  - `Effect.match` mapping decode/fetch failure to `{ _tag: "error" }`, disabled error code to `{ _tag: "disabled" }`, other error codes to error, and success to `{ _tag: "ok", response }`.
  - No throw, no Promise.all, no hand-written unknown guards.

### `apps/web/app/routes/api.card-search.ts` and `api.card-names.ts`

- Import `SEARCH_RESPONSE_HEADERS`, `searchDisabledEnvelope`, and the derived response types from `~/features/workshop/builder/search-api`.
- Use `SEARCH_RESPONSE_HEADERS` for every `data(...)` response and `searchDisabledEnvelope()` for flag-off in both routes.
- Type every route payload against the derived schema types (`CardSearchApiResponse` / `CardNamesApiResponse`) without changing wire shapes, status codes, or existing validation/error mapping.
- `/api/card-search` keeps validation/defaults (limit 10, offset 0, mode cards only, non-standard ruleset invalid) and success fields; `/api/card-names` keeps sorted deduped names from `StandardCardPool`.

### `apps/web/app/features/workshop/builder/BuilderSearchPanel.tsx`

- Remove local `CardSearchApi*` types, `UNAVAILABLE_MESSAGE`/`LOAD_MORE_ERROR`, request URL construction, and `isCardSearchApiResponse`.
- Use `BuilderSearchSnapshot` from `search-api.ts`; `submitted` state/ref holds that type.
- `runSearch(snapshot)` builds AbortController/request id/start time as today, then `Effect.runPromise(requestBuilderSearch(snapshot, 0, controller.signal)).then((outcome) => ...)` for the current id:
  - disabled -> phase disabled, analytics `disabled`, `onDisabled?.()`
  - error -> phase error, analytics error (`match: "none"`, `resultBucket: "0"`)
  - ok -> results state, phase idle, analytics success/empty with match kind and total
- `loadMore()` reuses the same submitted snapshot and `requestBuilderSearch(snapshot, current.results.length, controller.signal)`:
  - ignore stale request ids before any state mutation
  - disabled -> clear loading, set phase disabled, `onDisabled?.()`
  - error -> clear loading, set `loadMoreError` to `BUILDER_SEARCH_ERROR_MESSAGE`
  - ok -> append results, update match fields and total, clear error/loading
- Error UI uses `BUILDER_SEARCH_ERROR_MESSAGE` for both initial error and load-more callout bodies; titles stay `Search unavailable` and `Could not load more cards`.
- Pass `onSubmit={onSubmit}` to `Combobox`; keep Form `onSubmit` for Search button/embedding behavior, suggestion selection, and Enter submit unified through `runSearch`.
- No duplicate URL/fetch/decode/guard code remains between `runSearch` and `loadMore`.

### `apps/web/app/features/workshop/builder/card-names.ts`

- Remove local `CardNamesSuccess`/`Failure` types and `isCardNamesResponse`.
- Use `Schema.decodeUnknown(CardNamesApiResponseSchema)(body)` inside the Effect pipeline, mapping decode failures to `CardNamesLoadError`, then resolve `body.names` or fail with `CardNamesLoadError` for `ok: false`.
- Keep the module-level promise cache, rejection cache clearing, and `resetBuilderCardNamesCacheForTests` behavior.

### `packages/logic/src/deck-builder/literal-search.ts`

- Add and export prepared forms while keeping existing exported helper signatures as wrappers:
  - `PreparedLiteralQuery { readonly normalizedText: string; readonly tokens: readonly string[] }` and `prepareLiteralQuery(text)` (empty/whitespace/ punctuation normalization consistent with current helpers).
  - `PreparedBuilderCard` carrying `card` plus normalized name, name tokens, set name, liveCode, canonical/raw collector, searchTokens set; `prepareBuilderCard(card)`.
  - `matchesPreparedLiteralCardQuery(card, query)`, `nearPreparedLiteralMatchDistance(card, query)`, `isPreparedExactLiteralMatch(card, query)` implementing the exact current strict/near/exact semantics.
  - `matchesLiteralCardQuery`, `nearLiteralMatchDistance`, `isExactLiteralMatch` delegate to prepared helpers.
- Update `packages/logic/src/deck-builder/index.ts` exports for the prepared types/functions.

### `packages/db/src/queries/card-builder-search.ts`

- Import `prepareLiteralQuery`, `prepareBuilderCard`, `matchesPreparedLiteralCardQuery`, `nearPreparedLiteralMatchDistance`, `isPreparedExactLiteralMatch`.
- Create `preparedQuery` once per request; build candidates with `{ card, input, prepared }` once; filter facets before preparing or prepare once after facet filter (one normalization pass per candidate used by both tiers).
- Strict filter uses `matchesPreparedLiteralCardQuery`; before sorting, map each strict candidate to include `exact = isPreparedExactLiteralMatch(prepared, preparedQuery)`; comparator reads `exact` booleans rather than calling `isExactLiteralMatch` per comparison.
- Near fallback uses `nearPreparedLiteralMatchDistance` over the same facet-filtered prepared candidates without re-normalizing query or cards.
- Keep ranking, `totalMatching`, slicing, mapping, error mapping, and layer wiring unchanged.

### `packages/db/src/queries/card-face.ts` (new) and callers

- Move `toCardFace(card: CardSearchResult): CardFace` (exact current body) into `packages/db/src/queries/card-face.ts`.
- `card-function-search-live.ts` imports `toCardFace` from `./card-face.js` and re-exports it (`export { toCardFace }`) so existing imports/tests stay compatible.
- `card-builder-search.ts` imports `toCardFace` from `./card-face.js`; no import from `card-function-search-live` remains in the builder search module graph.

### Tests

- **B1:** update `builder-components.test.tsx` panel tests to submit non-empty queries with one Enter press (with suggestions open and no highlighted option) rather than Escape then Search click; add a dedicated single-Enter test asserting exactly one search request and no selection. Add Combobox unit tests for Enter `onSubmit` with no active option and ArrowDown+Enter selecting without onSubmit. Update `workshop.spec.ts` builder search, Show more, real transport, and mobile tests to press Enter once after filling a query instead of Escape/click. Empty-query Search button clicks remain.
- **B2:** add a static source assertion in `card-builder-search.test.ts` that `card-builder-search.ts` does not contain `card-function-search-live`; keep `card-function-search-live.test.ts` toCardFace tests green via re-export.
- **A1/A2:** add `apps/web/app/features/workshop/builder/search-api.test.ts` for schema decoding (valid success/error/names, malformed/missing/unknown rejected) and `requestBuilderSearch` outcomes (ok, disabled, invalid/unavailable error, malformed body, non-OK/network reject). Update route tests to keep typed envelopes; no test expectation changes for wire payloads.
- **A3:** add prepared-helper tests in `literal-search.test.ts` proving `prepareLiteralQuery`/`prepareBuilderCard` with strict, near, and exact prepared methods match wrapper results across folded, typo, short-token, and exact-code cases.
- **T1:** after awaiting the first resolved `loadBuilderCardNames`, call it again and assert fetch still called once and same names.
- **T2:** assert offsets/limit/q on the failed Show-more call and both Retry calls are `10`/`10`/query.
- **T3:** add analytics assertions for malformed response and rejected fetch both emitting `error` (`resultBucket: "0"`, `match: "none"`), and add umami stub to unmount-abort assertion: after unmount, settle the pending fetch (resolve or reject with an abort error), flush microtasks, assert `signal.aborted`, and assert zero events emitted.
- **T4:** add 5-character fixture (`Auras`; `aurxs` -> 1, `aurzz` -> null).
- **T5:** add Show-more test with a submitted Trainer filter asserting page-2 URL has `cat=trainer`, `q`, `limit=10`, `offset=10`.
- **T6:** capture page-request AbortSignal and assert aborted after new search; return replacement page with `totalMatching > 10`, assert no Callout, Show more enabled, and late page rows absent.
- **T7:** expand near fixtures with variation in release date (set ids sv10/sv08), regulation mark, set name, collector, and docId; assert full ordered cardIds at distance 1 ties and distance 2; add `limit: 1`/`offset` assertions proving `totalMatching` before paging and page-2 near row.
- **T8:** Combobox tests press ArrowDown twice to reach the second option, ArrowUp to return highlight to the first, assert the first option is highlighted/active, then Enter selects the first option without calling `onSubmit`; add spinner presence assertion (`svg.animate-spin`) during loading, and select Farfetch'd and Ultra Ball in folded pass-through test.
- **A5:** no code/test change; accepted advisory documented in this spec and implementation handoff.

## Data and interface shapes

```ts
// packages/logic/src/deck-builder/literal-search.ts additions
export interface PreparedLiteralQuery {
  readonly normalizedText: string;
  readonly tokens: readonly string[];
}
export interface PreparedBuilderCard {
  readonly card: BuilderCardInput;
  readonly canonical: null | string;
  readonly liveCode: null | string;
  readonly name: string;
  readonly nameTokens: readonly string[];
  readonly rawLocal: null | string;
  readonly searchTokens: ReadonlySet<string>;
  readonly setName: string;
}
export const prepareLiteralQuery: (text: string) => PreparedLiteralQuery;
export const prepareBuilderCard: (card: BuilderCardInput) => PreparedBuilderCard;
export const matchesPreparedLiteralCardQuery: (card: PreparedBuilderCard, query: PreparedLiteralQuery) => boolean;
export const nearPreparedLiteralMatchDistance: (card: PreparedBuilderCard, query: PreparedLiteralQuery) => number | null;
export const isPreparedExactLiteralMatch: (card: PreparedBuilderCard, query: PreparedLiteralQuery) => boolean;

// apps/web/app/features/workshop/builder/search-api.ts
export type CardSearchApiResponse = Schema.Schema.Type<typeof CardSearchApiResponseSchema>;
export type CardSearchApiSuccess = Schema.Schema.Type<typeof CardSearchApiSuccessSchema>;
export type CardNamesApiResponse = Schema.Schema.Type<typeof CardNamesApiResponseSchema>;
export const SEARCH_RESPONSE_HEADERS: { readonly "Cache-Control": "no-store" };
export const BUILDER_SEARCH_ERROR_MESSAGE: string;
export const searchDisabledEnvelope: () => { readonly error: { readonly code: "disabled"; readonly message: string }; readonly ok: false };
export interface BuilderSearchSnapshot { readonly facets: FacetSpec; readonly q: string; }
export type BuilderSearchRequestOutcome =
  | { readonly _tag: "ok"; readonly response: CardSearchApiSuccess }
  | { readonly _tag: "disabled" }
  | { readonly _tag: "error" };
export const buildBuilderSearchPath: (snapshot: BuilderSearchSnapshot, offset: number) => string;
export const requestBuilderSearch: (
  snapshot: BuilderSearchSnapshot,
  offset: number,
  signal: AbortSignal,
) => Effect.Effect<BuilderSearchRequestOutcome>;
```

Compatibility: response wire shapes, routes, headers, status codes, defaults, sorting, ranking, cache behavior, and stored data are unchanged. Only internal decoding/types, Enter submission behavior, module import boundary, and normalization reuse change.

## Test cases

1. **(ui) Combobox Enter submit:** Harness with `onSubmit` spy, options, names; type `ultra` (options open), press Enter once with no ArrowDown -> `onSubmit` called once and `onSelect` not called. ArrowDown then Enter still calls `onSelect` once and not `onSubmit`. Enter with no options and onSubmit calls onSubmit.
2. **(builder) Enter submits typed query with suggestions open:** names loaded; type `ultra`, suggestion option visible; press Enter once; exactly one `/api/card-search` request with `q=ultra`, `limit=10`, `offset=0`; no Escape step; explicit button submission still tested for empty query. Existing near, Show more, paging snapshot, analytics, retry tests submit via Enter and no longer mask B1.
3. **(logic) Prepared matching equivalence:** prepared strict/near/exact helpers match wrapper results for `Professor's Research` folded query, `ultrra ball` distance fallback, `SSP 76` exact, and empty query; prepared object can be reused repeatedly.
4. **(db) Module boundary:** source of `card-builder-search.ts` does not contain `card-function-search-live`; `CardFunctionSearchLive`/`toCardFace` legacy tests remain green; builder search tests pass with `toCardFace` from `card-face.ts`.
5. **(web) Search API schema/request helper:** `CardSearchApiResponseSchema` decodes valid success (with full CardFunctionResult including printed ref/entry) and error envelopes; rejects missing matchKind/didYouMean, unknown error code, malformed results; `CardNamesApiResponseSchema` decodes names/error and rejects malformed. `requestBuilderSearch` returns ok, disabled, error for invalid/unavailable, malformed body, non-OK response, and rejected fetch; `buildBuilderSearchPath` sets sorted mode/limit/offset/q/facets.
6. **(builder) Show more Retry URL:** failed Show-more call and both Retry requests all use `offset=10`, `limit=10`, same q/facets; Callout remains while pending, success clears it and appends.
7. **(builder) Submitted facets on Show more:** apply Trainer filter before first search, search via Enter, click Show more; page-2 request contains `cat=trainer`, q, `limit=10`, `offset=10`; rows append under same filter snapshot.
8. **(builder) Superseded page abort/reset:** capture pending page AbortSignal; submit new search before page resolves; signal becomes aborted; new response with `totalMatching` 12 renders no error Callout, enabled Show more, and no late page rows.
9. **(builder) Analytics malformed/network/abort:** malformed body and rejected fetch each emit `builder-search` with outcome `error`, resultBucket `0`, match `none`; unmount-abort test stubs umami, unmounts, settles the pending fetch after unmount, flushes microtasks, and asserts zero events with the abort signal set.
10. **(logic) 5-char typo threshold:** name `Auras` matches `aurxs` distance 1 and rejects `aurzz` (distance 2); 4-char and 6-char cases still pass.
11. **(web) Card-names sequential cache:** after first resolved load, call `loadBuilderCardNames()` again; fetch remains called once and returns same names; concurrent and failure-clear cases unchanged.
12. **(db) Near ordering and paging:** fixtures with tokens distance 1 and 2 and varied release dates (`sv10` vs `sv08`), regulation marks, set names, collector numbers, docIds assert full order: newest release first, then regulation mark descending, set name ascending, numeric collector, docId; `limit: 1, offset: 0` returns first near row with `totalMatching` full count and `offset: 1` returns next near row.
13. **(ui) Combobox ArrowUp/spinner/folded selections:** ArrowDown twice to second option, ArrowUp once returns highlight to first, assert first option is highlighted, then Enter selects first; loading renders `svg.animate-spin` plus text; folded query selects Professor's Research, Farfetch'd, and Ultra Ball sequentially.
14. **(E2E) Workshop Playwright:** builder search, Show more, real transport, and mobile tests press Enter once after filling queries (no Escape-first); autocomplete selection test unchanged; disabled fallback/non-standard/paste/unsaved/mobile tests stay green.

## Verification commands

- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter @pokedojo/db test`
- `pnpm --filter @pokedojo/ui test`
- `pnpm --filter @pokedojo/ui build-storybook`
- `pnpm --filter web test`
- `pnpm --filter web test -- app/features/workshop/api-card-search-route.test.ts app/features/workshop/api-card-names-route.test.ts app/features/workshop/builder/builder-components.test.tsx app/features/workshop/builder/card-names.test.ts app/features/workshop/builder/search-analytics.test.ts app/features/workshop/builder/search-api.test.ts app/features/workshop/workshop-deck-route-component.test.tsx`
- `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop tests/e2e/workshop.spec.ts --workers=1`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- Reconfirm recorded payload evidence remains unchanged by these internal fixes: card-search 10 vs 25 rows (9,433 vs 23,458 bytes fixture; baseline 10,480/27,552) and `/api/card-names` fixture 72 bytes / synthetic 3,546-name list 73,380 bytes raw.

## Docs and generated updates

- This revision supersedes `docs/specs/2026-12-25-deck-builder-search.md` after passing its spec check; set the prior spec frontmatter status to `superseded` without editing its body.
- Update `docs/INDEX.md` feature/spec links to the active review-1 spec if needed.
- No new glossary terms, ADRs, migrations, or generated data files. Record A5 accepted advisory in the implementation handoff/report.

## Rollback and stop points

- Revert the review-fix commit(s) on `feat/587-deck-builder-search`; no data/schema changes.
- Stop and route back if schema validation rejects valid live payloads, if Enter handling double-submits or submits while selecting an option, if prepared matching changes ranking/fallback results, if Show-more/abort/error behavior diverges from prior approved behavior, or if any required gate fails.
- A5 advisory remains accepted; stop only if profiling shows a user-visible keystroke regression requiring a larger index-contract change.

## Open gaps

None. A5 is accepted as an advisory without code change and documented here.
