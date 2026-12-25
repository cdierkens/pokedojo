---
title: Streamline deck builder search (code-change spec)
status: superseded
date: 2026-12-25
---

# Streamline deck builder search (code-change spec)

## Source

- Ticket: [#587](https://github.com/cdierkens/pokedojo/issues/587) `feat(web): streamline deck builder search`
- Plan: `docs/plans/2026-12-25-deck-builder-search.md` (status: active; approved by Chris 2026-12-25; plan challenge round 3 pass at confidence 90)
- Plan report: `docs/reports/write-plan-2026-12-25-deck-builder-search.report.json`
- Baseline captured 2026-12-25 on this worktree before changes: `pnpm typecheck` passed 11 packages; `pnpm test` passed 11 packages (web 86 files / 748 tests, logic 91 / 673, db 38 / 331, types 15 / 121).
- Glossary and ADRs: existing Workshop, Deck, DeckVersion, Card Search, and card-function terms; no new term or ADR. This spec supersedes, for builder search only, the Function-mode decision at `docs/plans/2026-12-23-deck-builder.md:149` and the server-only/no-client-index decision at `docs/plans/2026-12-23-deck-builder.md:128`. Prior dated plans and specs stay unedited.

## Change summary

Make the Workshop builder's card search one Cards-only literal path:

1. Remove Function mode from the builder UI, filter dialog text locks, API branch, and `CardBuilderSearch` service dependency on `CardFunctionSearch`, while keeping the deterministic Function filter and `/toolbelt/card-search` unchanged.
2. Normalize literal matching for accents, apostrophes, punctuation, and whitespace; add a bounded name-token near-match fallback with did-you-mean name buttons only when strict matching returns zero cards.
3. Default result pages to 10 printing rows with offset paging and Show more appending the next 10; Show more and Retry use a captured submitted request snapshot.
4. Add a reusable `Combobox` primitive in `packages/ui`, a compact sorted/deduped card-name list in `@pokedojo/logic`, a loader-only `/api/card-names` route backed by `StandardCardPool`, a client session cache, and name-only suggestions that fill the query and immediately submit a search.
5. Emit bucketed `builder-search` and `builder-card-add` analytics with no query text, card names, card ids, set codes, or printing refs.

No storage schema, migration, backfill, or write-path change.

## Code touchpoints

### `packages/logic/src/deck-builder/normalize.ts` (new)

- Export `normalizeCardSearchText(value: string): string`: NFKD normalize, remove combining marks (`/\p{M}+/gu`), lowercase, remove straight/curly apostrophes (`'`, `’`), replace remaining non-letter/non-digit runs with one space (`/[^\p{L}\p{N}]+/gu`), trim and collapse spaces. Examples: `"Pokémon"` -> `"pokemon"`, `"Professor's Research"` -> `"professors research"`, `"Farfetch'd"` -> `"farfetchd"`, `"PR-SW"` -> `"pr sw"`, `"Basic {G} Energy"` -> `"basic g energy"`.
- Export `normalizeCardQueryTokens(text: string): readonly string[]`: split raw `text.trim()` on whitespace, normalize each raw token with `normalizeCardSearchText`, drop empty strings. `"PR-SW"` is one query token `"pr sw"`; `"Professor's Research"` is `["professors", "research"]`; `""` and punctuation-only queries return `[]`.

### `packages/logic/src/deck-builder/literal-search.ts`

- Update `matchesLiteralCardQuery(card, text)` to use `normalizeCardQueryTokens(text)`. If tokens length is 0 return `true`. Compute normalized `card.name`, `card.setName`, `card.liveCode`, `canonicalCollectorNumber(card.localId)`, raw `card.localId`, and normalized `searchTokens`. Every token must satisfy at least one: normalized name includes token, normalized set name includes token, token equals normalized live code, token equals normalized canonical collector number, token equals normalized raw local id, or token equals a normalized `searchTokens` entry. Existing AND semantics and substring behavior stay.
- Update `isExactLiteralMatch(card, text)` to compare `normalizeCardSearchText(text)` (non-empty) against `normalizeCardSearchText(card.name)` or normalized `` `${liveCode} ${canonicalCollectorNumber(localId)}` ``, normalized `` `${liveCode} ${localId}` ``, normalized canonical collector number, or normalized raw `localId`. Empty or whitespace text returns `false`.
- Add `nearLiteralMatchDistance(card: BuilderCardInput, text: string): number | null`:
  - Empty token list returns `null`.
  - For each normalized query token, cost is `0` when the token passes the strict token predicate above. Otherwise, a token shorter than 4 normalized characters fails. A token of length 4 or 5 allows edit distance at most 1; length 6+ allows at most 2. Compare against each whitespace token of normalized `card.name` using bounded Levenshtein distance; take the smallest allowed distance. If no name token is within threshold, return `null`.
  - Return the sum of token costs. A skill query typo such as `ultrra ball` against `Ultra Ball` gives cost 1; `profesor research` against `Professor's Research` gives cost 2.
- Add `didYouMeanNames(results: readonly { readonly name: string }[], limit = 3): readonly string[]` returning unique names in input order up to `limit`.
- Keep `comparePrintingResults`, `setReleaseDateForSetId`, `BuilderCardInput`, and `PrintingComparatorInput` behavior unchanged.

### `packages/logic/src/deck-builder/names.ts` (new)

- Export `CARD_NAME_SUGGESTION_MIN_CHARS = 2` and `CARD_NAME_SUGGESTION_LIMIT = 8`.
- Export `buildCardNameIndex(cards: readonly { readonly name: string }[]): readonly string[]`: trim names, drop empty, dedupe by `normalizeCardSearchText(name)` keeping the first trimmed display name, and sort by normalized name ascending then original name ascending.
- Export `suggestCardNames(names: readonly string[], query: string, limit = CARD_NAME_SUGGESTION_LIMIT): readonly string[]`: normalize the query; if its normalized length is below 2 return `[]`. Keep names whose normalized name includes the normalized query, rank prefix matches (`normalizedName.startsWith(normalizedQuery)`) before substring matches, then normalized name ascending, original name ascending; slice to `limit` and return original display names. Do not mutate the input.

### `packages/logic/src/deck-builder/types.ts` and `index.ts`

- Remove `CardBuilderMode`.
- Replace `CardBuilderQuery extends CardFunctionQuery` with a standalone builder query:
  ```ts
  export interface CardBuilderQuery {
    readonly facets?: FacetSpec;
    readonly limit?: number;
    readonly offset?: number;
    readonly ruleset: Ruleset;
    readonly text?: string;
  }
  ```
  `FacetSpec` comes from `../card-function/types.js`, `Ruleset` from `../ruleset/ruleset.js`, and `CardFunctionQuery`/Function-mode fields stay on the shared card-function query untouched.
- Add:
  ```ts
  export interface CardBuilderSearchResponse extends CardFunctionSearchResponse {
    readonly didYouMean: readonly string[];
    readonly matchKind: "literal" | "near";
  }
  ```
  `CardFunctionSearchResponse` and its `CardFunctionSearch` consumer stay unchanged.
- Update `packages/logic/src/deck-builder/index.ts` exports: remove `CardBuilderMode`; add `CardBuilderSearchResponse`; export `didYouMeanNames`, `nearLiteralMatchDistance`, `normalizeCardSearchText`, `normalizeCardQueryTokens` from `literal-search.ts`/`normalize.ts`; export `CARD_NAME_SUGGESTION_LIMIT`, `CARD_NAME_SUGGESTION_MIN_CHARS`, `buildCardNameIndex`, `suggestCardNames` from `names.ts`. Root `packages/logic/src/index.ts` already re-exports deck-builder.

### `packages/db/src/queries/card-builder-search.ts`

- `CardBuilderSearch.search` returns `Effect.Effect<CardBuilderSearchResponse, CardBuilderSearchError | RulesetNotPopulatedError>`.
- `CardBuilderSearchDeps` becomes `{ readonly functions: CardFunctionQueries; readonly now?: () => number; readonly pool: StandardCardPoolService }`. Remove `functionSearch` and the `CardFunctionSearch` imports/branch.
- Cards query flow:
  1. Reject non-populated ruleset with `RulesetNotPopulatedError`.
  2. Load `pool.get({ includeBasicEnergy: true, ruleset: "standard" })` and cached `functions.listAll()` entries as today.
  3. Read `text = query.text?.trim() ?? ""`, `facets = query.facets ?? {}`, `limit = query.limit ?? 10`, `offset = query.offset ?? 0`.
  4. Build `{ card, input }` pairs with `toBuilderInput` for every pool card.
  5. Filter pairs with `matchesFacets(input, facets)` first, then `matchesLiteralCardQuery(input, text)` for the strict tier.
  6. If strict pairs exist: `matchKind = "literal"`, rank with `comparePrintingResults` using exact flags from `isExactLiteralMatch`, `didYouMean = []`.
  7. Else compute `nearLiteralMatchDistance(input, text)` over the facet-filtered pairs, keep non-null distances, sort by distance ascending then `comparePrintingResults` with both exact flags `false`. If near pairs exist: `matchKind = "near"` and `didYouMean = didYouMeanNames(nearPairs.map(({ card }) => ({ name: card.name })), 3)`; otherwise `matchKind = "literal"`, `didYouMean = []`, no results.
  8. `totalMatching` is the chosen ranked tier length before slicing. Page is `ranked.slice(offset, offset + limit)`.
  9. Map only the paged pairs to `CardFunctionResult` as today (`toCardFace`, `printing: toPrintingInfo`, `matchedEntries` filtered by clicked `facets.functions` when present, zeros for score/playRate, empty matchedArchetypes). Return `{ results, textFacets: {}, totalMatching, matchKind, didYouMean }`.
- Keep `CardBuilderSearchError` and error wrapping for pool/entries failures. `CardBuilderSearchLive` drops `CardFunctionSearchLive` and pipes only `StandardCardPoolLive` and `CardFunctionQueriesLayer`. `makeCachedBuilderSearch` resolves `[StandardCardPool, CardFunctionQueriesTag]` and calls `makeCardBuilderSearch({ functions, pool })`.

### `apps/web/app/routes/api.card-search.ts`

- Schema: `mode` optional literal `"cards"` default `"cards"`; `q` optional string default `""`; `limit` optional integer 1..100 default `10`; `offset` optional integer >= 0 default `0`. Read `offsetRaw` like existing raw params. Any other mode value (including `function`), invalid limit/offset, or non-standard `ruleset` returns `{ ok: false, error: { code: "invalid", message: "That search request was invalid." } }` with HTTP 200 and `Cache-Control: no-store`.
- Keep flag-off disabled envelope and existing `isEnabled("card-search", request)` check.
- Remove the Function mode branch. Build `CardBuilderQuery` as `{ facets: state.facets, limit, offset, ruleset: "standard", text: q.trim() }`; `parseSearchParams` still supplies clicked facets; ignored parser params do not reach the query.
- Success response is `{ ok: true, mode: "cards", results, totalMatching, matchKind, didYouMean, textFacetsParams }` where `textFacetsParams` is encoded from `response.textFacets` (empty string for Cards mode). Drop `parsedTilt` and `parsedFreeTextForVector` from the success envelope. Error mapping stays: `RulesetNotPopulatedError` -> invalid, other failures -> unavailable, HTTP 200 `no-store`.

### `apps/web/app/routes/api.card-names.ts` (new)

- Loader-only JSON resource route at `/api/card-names`.
- Headers `{ "Cache-Control": "no-store" }`; flag check `isEnabled("card-search", request)` returns existing disabled envelope when off, without calling the pool.
- Effect program resolves `StandardCardPool`, calls `pool.get({ includeBasicEnergy: true, ruleset: "standard" })`, and returns `buildCardNameIndex(poolData.cards)`, provided with `StandardCardPoolLive`. Return `{ ok: true, names }`; map pool failures to `{ ok: false, error: { code: "unavailable", message: "Card names are unavailable right now. Try again." } }`, HTTP 200 `no-store`.

### `apps/web/app/features/workshop/builder/BuilderFilterDialog.tsx`

- Remove `onClearSearch` and `textFacets` from props. Remove imports/usages of `FACET_KEYS`, `isFacetAsserted`, `Callout`, and lock helpers `locked`, `lockedSet`, `lockedKeys`, `mergedSet`.
- Keep `Dialog`, `Button`, `Checkbox`, `Field`, `Input`, `Label`, `RangeInput`, `ToggleChipGroup`, all existing filter sections including the deterministic `Function` toggle (`FUNCTIONS`/`FUNCTION_OPTIONS`), and `Apply filters`, `Cancel`, `Clear all`, rarity comma parsing, and local `draft` state. Controls read `draft` directly: category/trainerType/type/stage/mechanic/regulationMark/setId/weakness/resistance use `draft.<key> ?? EMPTY`; ability uses `draft.hasAbility === true`; HP/retreat/attack cost use `draft.<key> ?? {}`; function chips use `new Set([...(draft.functions ?? [])].map((selector) => selector.function))`; no `isDisabled` lock props. Delete the lock callout.

### `apps/web/app/features/workshop/builder/card-names.ts` (new)

- Export `loadBuilderCardNames(): Promise<readonly string[]>` and `resetBuilderCardNamesCacheForTests(): void`.
- Module-level `cachedNames: Promise<readonly string[]> | null`. Return existing promise when present. Fetch `/api/card-names`; reject on non-OK response, invalid JSON shape, or `ok: false`; resolve `body.names` on `{ ok: true, names: string[] }`. On rejection clear the cache before rethrowing so a later mount can retry. No request per keystroke.

### `apps/web/app/features/workshop/builder/search-analytics.ts` (new)

- Export result buckets `0 | 1-10 | 11-50 | 51+` via `resultCountBucket(totalMatching)`; duration buckets `lt100 | 100-500 | 500-1500 | gt1500` via `durationBucket(durationMs)` with boundaries under 100, under 500, under 1500, then `gt1500`.
- Export `trackBuilderSearch({ outcome, totalMatching, durationMs, match }): void`: `outcome` is `success | empty | error | disabled`; `match` is `literal | near | none`; emits `track("builder-search", { outcome, resultBucket: resultCountBucket(totalMatching ?? 0), durationBucket: durationBucket(durationMs), match })` using `~/lib/analytics`.
- Export `trackBuilderCardAdd(outcome: AddPrintingOutcome): void`: emits `track("builder-card-add", { outcome })` with `added | incremented | copy-limit | unaddable`.
- Payloads contain no query text, card names, card ids, set codes, or printing refs.

### `apps/web/app/features/workshop/builder/BuilderSearchPanel.tsx`

- Replace `Input` with `Combobox`; remove mode toggle/Function state, `materialized`, parsed facet chips and lock Callout, Clear search, `parseFacetParams`, `TEXT_PREFIX`, `facetChips`, and `Badge` usage. Keep `Form`, search submit button (`Search` icon plus `isLoading`), `Filters` button opening `BuilderFilterDialog`, result list, empty state, disabled fallback, and error Retry.
- State model:
  - `q` (live input), `clickedFacets` (live staged filters), `filterOpen`, `namesState` (`loading | ready | error`) plus loaded names, and `submittedSnapshot: { q, facets } | null` captured only by a search submission.
  - Results state `{ results, totalMatching, matchKind, didYouMean } | null`, `phase: "idle" | "searching" | "error" | "disabled"`, `loadMoreError: string | null` (retained while a page retry is pending), `isLoadingMore`, request id/abort refs as today.
  - Mount effect calls `loadBuilderCardNames()` once; sets names ready or error; cleanup ignores results after unmount.
- Query construction: `facetsToParams(snapshot.facets)`, set `mode=cards`, `limit=10`, `offset=<0 or results.length>`, set `q` only when non-empty, sort, fetch `/api/card-search?...`. Never send `m`, `t`, `v`, or `p*`.
- `runSearch(snapshot)` starts a new search attempt: abort previous, increment request id, set `submittedSnapshot` and snapshot ref, set `phase=searching`, clear results/load-more error, record `Date.now()` start, fetch offset 0. On settle for the current request id: validate the builder response guard (error envelope shape, or `mode === "cards"`, array results, numeric totalMatching, `matchKind` literal/near, `didYouMean` string array, `textFacetsParams` string). Disabled calls `onDisabled?.()` and sets phase disabled; malformed/non-OK/network sets error with UNAVAILABLE message; success sets results `{ results, totalMatching, matchKind, didYouMean }`, `phase="idle"` (results shown), and calls `trackBuilderSearch` once for that attempt with outcome success when results non-empty, empty when zero, match from response. Every settled user attempt emits once: explicit submit, suggestion selection, initial Retry. Superseded/aborted/unmounted attempts emit nothing. Show more and Show-more Retry emit nothing.
- `onSubmit` calls `runSearch({ facets: clickedFacets, q })`. Suggestion selection (`onSelect` from `Combobox`) sets `q` to option label, closes suggestions, and calls `runSearch({ facets: clickedFacets, q: option.label })`. Initial error Retry calls `runSearch(submittedSnapshot)` (new attempt, new event).
- Suggestion options: compute normalized query length with `CARD_NAME_SUGGESTION_MIN_CHARS`; only when names are ready and normalized query length >= 2, call `suggestCardNames(names, q)` and map to `ComboboxOption { id: name, label: name }`. Pass `isLoading={namesState === "loading" && queryLongEnough}`, `emptyMessage={namesState === "loading" && queryLongEnough ? "Loading card names…" : namesState === "ready" && queryLongEnough ? "No matching card names" : undefined}`. Names error gives no options/message/loading and never blocks search. `onInputChange` only updates local `q`.
- Show more: when results exist and `results.length < totalMatching`, render a `Button variant="outline" isLoading={isLoadingMore}` labelled `Show more` after the list. Clicking Show more or inline page-error Retry starts a page request: it sets `isLoadingMore=true` and requests offset `results.length` with the captured `submittedSnapshot` (not live `q` or `clickedFacets`), limit 10. Both controls render `isLoading={isLoadingMore}` and are disabled while pending. Do not clear `loadMoreError` when a page request starts; keep the existing rows and, for a retry, the inline `Callout` and its Retry button mounted while pending so the pending state is observable. Show more and Show-more Retry run the same response guard and request-id/abort handling as `runSearch`; a malformed/non-OK/network response keeps existing results and sets or replaces `loadMoreError`, a disabled envelope calls `onDisabled` and sets phase disabled, and a stale response (superseded by a new submit or unmount) is ignored without mutating results, `loadMoreError`, or `isLoadingMore`. On success append response results, update totalMatching/matchKind/didYouMean, and clear `loadMoreError` and `isLoadingMore`; on failure clear only `isLoadingMore` (for the current request id) and leave the Callout mounted with Retry enabled for another attempt. The inline Callout is `Callout variant="critical" title="Could not load more cards"` with a `Retry` Button following the same loading contract. `runSearch` resets `isLoadingMore=false` and `loadMoreError=null` before starting and aborts any page request; a new submit while Show more is pending aborts it and ignores its late response.
- Rendering:
  - Result count via existing `ResultCount shown={results.length} total={totalMatching}`; `BuilderResultList` renders all accumulated printing rows (no name rollup).
  - Near-match hint when `matchKind === "near"` and results exist: `Callout variant="info" title={`No exact matches for “${submittedSnapshot.q}”`}` with text `Showing close matches for “${submittedSnapshot.q}”.`; when `didYouMean` non-empty show `Did you mean:` followed by one `Button size="sm" variant="outline" type="button"` per name; click calls `setQ(name)` and `runSearch({ facets: clickedFacets, q: name })`. Strict responses and empty results without `didYouMean` show no hint.
  - Empty results: existing `EmptyState` with `No matches for “${submittedSnapshot.q}”` when query non-empty, otherwise `No matches for these filters`.
  - Error phase: existing `Callout variant="critical" title="Search unavailable"` with Retry; disabled phase renders nothing after `onDisabled`; searching phase shows existing `Searching…` and skeletons and disables input/Combobox, search button, and Filters button.
  - Idle helper copy: `Search by card name, set code, or collector number to add an exact printing.` plus a react-router `Link` labelled `Looking for what a card does? Try Card Search` to `/toolbelt/card-search` with `target="_blank"` and `rel="noreferrer"`.
  - Combobox `aria-label="Search cards by name, set, or number"`, placeholder `e.g. "Ultra Ball", "SSP 76", "76"`, value `q`, onInputChange updating `q`, onSelect selecting a suggestion. Keep `Form method="get"` submit prevention and Enter search when no suggestion is chosen.

### `apps/web/app/features/workshop/builder/BuilderResultList.tsx` and deck route

- `BuilderResultList` stays printing-level and unchanged except any prop typing impacts `CardFunctionResult` (none).
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`: import `trackBuilderCardAdd`; in `handleAdd`, call `trackBuilderCardAdd(outcome.outcome)` after `addPrinting` returns, before the branch handling. No other route behavior changes.

### `packages/ui/src/components/Combobox.tsx`, `Combobox.stories.tsx`, `packages/ui/src/index.ts`

- Export:
  ```ts
  export interface ComboboxOption {
    readonly id: string;
    readonly label: string;
  }

  export interface ComboboxProps {
    readonly "aria-label": string;
    readonly className?: string;
    readonly emptyMessage?: string;
    readonly id?: string;
    readonly isDisabled?: boolean;
    readonly isLoading?: boolean;
    readonly name?: string;
    readonly onInputChange: (value: string) => void;
    readonly onSelect: (option: ComboboxOption) => void;
    readonly options: readonly ComboboxOption[];
    readonly placeholder?: string;
    readonly value: string;
  }
  ```
- Build on `react-aria-components` (`ComboBox`, its `Input`, `Popover`, `ListBox`, `ListBoxItem` or `ComboBox` collection equivalents). Controlled `inputValue={value}`, `selectedKey={null}` or equivalent so a suggestion can be selected again and custom text stays allowed (`allowsCustomValue`). Pass `defaultFilter={() => true}` (or equivalent bypass of internal filtering) because the caller supplies already-normalized options; React Aria's default `contains` would hide punctuation/accent-folded matches such as input `professors research` with option `Professor's Research` or input `farfetchd` with option `Farfetch'd`. `onInputChange` forwards typing; selection resolves the option id from current `options` and calls `onSelect(option)` (never mutates value itself). Listbox is hidden when `options` is empty and no `emptyMessage`/`isLoading` message is supplied (`allowsEmptyCollection` tied to loading/message).
- Keyboard and ARIA: input has accessible name from `aria-label` plus `htmlFor`/`id` when supplied; ArrowDown/ArrowUp move active option, Enter selects highlighted option without submitting an enclosing form, Escape closes, click selects; options expose listbox/option semantics; highlight state visible; `aria-activedescendant` provided by the react-aria primitive.
- States and tokens: input uses the same complete control contract as `Input` (`bg-surface-raised`, `text-content-primary`, `placeholder:text-content-subtle`, `border-input`, rounded, `focus-visible:ring-2 focus-visible:ring-ring`, `disabled:pointer-events-none disabled:opacity-50`) with `h-10`; popover uses `bg-surface-raised`, `border-border`, shadow, rounded; options use `text-content-primary`, focused/highlighted `bg-surface-sunken`, disabled `opacity-50`. `isLoading` shows a spinner in the input and, when the popover is open, `Loading suggestions…`; empty options with `emptyMessage` show the message; disabled disables the control; no raw colors or arbitrary values where a token utility exists.
- Add `export * from "./components/Combobox";` to `packages/ui/src/index.ts`.
- Add `Combobox.stories.tsx` (title `Atoms/Combobox`, at least Default with options/placeholder and a Loading or Empty story) and `packages/ui/src/__tests__/combobox.test.tsx`.

### Tests and E2E mocks

- Update `packages/logic/src/deck-builder/literal-search.test.ts`, add `normalize.test.ts`/`names.test.ts` (names may live in literal-search or separate; exact assertions below).
- Update `packages/db/src/queries/card-builder-search.test.ts` fixture to `{ functions, now, pool }`; remove Function-mode cases and `functionSearch`; add near fallback, paging/default, and layer dependency assertions.
- Update `apps/web/app/features/workshop/api-card-search-route.test.ts`; add `apps/web/app/features/workshop/api-card-names-route.test.ts`.
- Update `apps/web/app/features/workshop/builder/builder-components.test.tsx`, add `card-names.test.ts`, `search-analytics.test.ts`; update `workshop-deck-route-component.test.tsx`.
- Add `packages/ui/src/__tests__/combobox.test.tsx`.
- Update `apps/web/tests/e2e/workshop.spec.ts`: add a dedicated `**/api/card-names**` route mock in a `beforeEach` (or every test that renders the builder) returning deterministic names; add `matchKind: "literal", didYouMean: []` to all `**/api/card-search**` response mocks; add assertions for `limit=10`, Show more offset, and name suggestions. Existing `**/api/card-search**` mocks only match the search URL and do not cover `/api/card-names`.

## Data and interface shapes

```ts
// packages/logic/src/deck-builder/types.ts
export interface CardBuilderQuery {
  readonly facets?: FacetSpec;
  readonly limit?: number;
  readonly offset?: number;
  readonly ruleset: Ruleset;
  readonly text?: string;
}
export interface CardBuilderSearchResponse extends CardFunctionSearchResponse {
  readonly didYouMean: readonly string[];
  readonly matchKind: "literal" | "near";
}

// packages/logic/src/deck-builder/literal-search.ts
export const nearLiteralMatchDistance: (card: BuilderCardInput, text: string) => number | null;
export const didYouMeanNames: (
  results: readonly { readonly name: string }[],
  limit?: number,
) => readonly string[];

// packages/logic/src/deck-builder/normalize.ts
export const normalizeCardSearchText: (value: string) => string;
export const normalizeCardQueryTokens: (text: string) => readonly string[];

// packages/logic/src/deck-builder/names.ts
export const CARD_NAME_SUGGESTION_MIN_CHARS = 2;
export const CARD_NAME_SUGGESTION_LIMIT = 8;
export const buildCardNameIndex: (
  cards: readonly { readonly name: string }[],
) => readonly string[];
export const suggestCardNames: (
  names: readonly string[],
  query: string,
  limit?: number,
) => readonly string[];

// packages/db/src/queries/card-builder-search.ts
export interface CardBuilderSearchDeps {
  readonly functions: CardFunctionQueries;
  readonly now?: () => number;
  readonly pool: StandardCardPoolService;
}
export interface CardBuilderSearch {
  readonly search: (
    query: CardBuilderQuery,
  ) => Effect.Effect<CardBuilderSearchResponse, CardBuilderSearchError | RulesetNotPopulatedError>;
}

// apps/web/app/routes/api.card-search.ts
type CardSearchApiResponse =
  | {
      readonly didYouMean: readonly string[];
      readonly matchKind: "literal" | "near";
      readonly mode: "cards";
      readonly ok: true;
      readonly results: readonly CardFunctionResult[];
      readonly textFacetsParams: string;
      readonly totalMatching: number;
    }
  | {
      readonly error: { readonly code: "disabled" | "invalid" | "unavailable"; readonly message: string };
      readonly ok: false;
    };

// apps/web/app/routes/api.card-names.ts
type CardNamesApiResponse =
  | { readonly names: readonly string[]; readonly ok: true }
  | {
      readonly error: { readonly code: "disabled" | "unavailable"; readonly message: string };
      readonly ok: false;
    };

// apps/web/app/features/workshop/builder/search-analytics.ts
export type BuilderSearchOutcome = "success" | "empty" | "error" | "disabled";
export type BuilderSearchMatch = "literal" | "near" | "none";
export type BuilderSearchResultBucket = "0" | "1-10" | "11-50" | "51+";
export type BuilderSearchDurationBucket = "lt100" | "100-500" | "500-1500" | "gt1500";
export const resultCountBucket: (totalMatching: number) => BuilderSearchResultBucket;
export const durationBucket: (durationMs: number) => BuilderSearchDurationBucket;
export const trackBuilderSearch: (input: {
  readonly durationMs: number;
  readonly match: BuilderSearchMatch;
  readonly outcome: BuilderSearchOutcome;
  readonly totalMatching?: number;
}) => void;
export const trackBuilderCardAdd: (outcome: AddPrintingOutcome) => void;
```

Backward compatibility: `/api/card-search` keeps HTTP 200 envelopes and `Cache-Control: no-store`; only the builder calls it. `mode=cards` and absent mode remain valid; `mode=function` becomes invalid. Cards responses add `matchKind` and `didYouMean` and drop parser fields (`parsedTilt`, `parsedFreeTextForVector`) because Function mode is removed. `CardFunctionSearch`, `CardFunctionQuery`, `CardFunctionSearchResponse`, `/toolbelt/card-search`, stored draft/deck/version data, and existing `addPrinting`/save behavior are unchanged. `/api/card-names` is additive and flag-gated. No migration or backfill.

## Test cases

1. **(logic) Normalization parity:** `normalizeCardSearchText("Pokémon") === "pokemon"`, `"Professor's Research"` and `"Professors Research"` both `"professors research"`, `"Farfetch'd"`/`"Farfetchd"` both `"farfetchd"`, `"PR-SW"` -> `"pr sw"`, punctuation/whitespace collapse; `normalizeCardQueryTokens("Professor's Research")` equals `["professors", "research"]`, `normalizeCardQueryTokens("PR-SW")` equals `["pr sw"]`, punctuation-only returns `[]`. Fails before: no normalize helpers.
2. **(logic) Strict normalized matching:** fixtures for `Pokémon Catcher` and `Professor's Research` match `pokemon`, `professors research`, `farfetchd` for `Farfetch'd`, and still match existing `SSP 76`, `076`, `76`, set name, and searchTokens cases from `literal-search.test.ts`. Exact boost returns true for normalized name/punctuation/code-number variants and false for empty/whitespace. Fails before: strict matching only lowercases raw text and misses folded forms.
3. **(logic) Near-match thresholds/ranking:** `nearLiteralMatchDistance` for `ultrra ball` against `Ultra Ball` equals 1; `profesor research` against `Professor's Research` equals 2; `zzzzz ball` returns `null`; a 3-letter mismatch returns `null`; a 4-5 character token allows distance 1 only; a 6+ character token allows distance 2 only; empty query returns `null`; strict matches return cost 0. `didYouMeanNames` returns unique names in input order capped at 3. Fails before: no near helper.
4. **(logic) Name index/suggestions:** `buildCardNameIndex` trims/drops blanks, dedupes normalized duplicates, and sorts alphabetically; `suggestCardNames` returns `[]` for `"u"`/punctuation, caps at 8, ranks prefix matches before substring matches, matches accent/apostrophe-folded queries, preserves display casing, and does not mutate input. Fails before: no name index helpers.
5. **(db) Cards search strict and near:** fixture with `Ultra Ball`, `Professor's Research`, and a near-only candidate: query `ultra` returns strict printings with `matchKind: "literal"`, `didYouMean: []`; `ultrra ball` and `profesor research` return intended card rows with `matchKind: "near"` and `didYouMean` names; a strict result set never includes near-only cards; clicked facets apply before both tiers, so a near match that fails a clicked facet is absent and zero strict+zero near returns `matchKind: "literal"`, `didYouMean: []`, `results: []`. Near-result ordering test: fixture with near candidates at distances 1 and 2 plus two distance-1 candidates differing in release date, regulation mark, set name, and collector number; assert returned `cardIds` are in distance-ascending order and, within a tied distance, `comparePrintingResults` tie-breaker order (newest release date, regulation mark, set name, collector, docId) with `totalMatching` counted before paging. Fails before: no near fallback/normalization.
6. **(db) Paging and default 10:** pool of 12 matching cards with `text: ""`; `search({ ruleset: "standard", text: "" })` (no limit/offset) returns 10 rows, `totalMatching: 12`; `limit: 10, offset: 10` returns the remaining 2 with `totalMatching: 12`; `offset: 12` returns `[]`; `derivePrintingIdentity` is called only for returned page rows (e.g., 1 for limit 1 on 3 cards). Existing entries cache TTL and facet function filter tests stay green. Fails before: no offset/default-10 slicing.
7. **(db) No Function dependency:** `CardBuilderSearchDeps` compiles without `functionSearch`; `CardBuilderSearchLive` type-checks as `Layer.Layer<CardBuilderSearch, unknown, never>` and is constructed with only `StandardCardPoolLive` and `CardFunctionQueriesLayer`; no test imports `CardFunctionSearch` for builder search. Fails before: Function branch/dependency exists.
8. **(web route) `/api/card-search` validation/envelopes:** flag off returns disabled envelope, 200 `no-store`, no search call; URLs with `mode=function`, `mode=nope`, `limit=0`, `limit=101`, `limit=abc`, `offset=-1`, `offset=abc`, and `ruleset=expanded` each return `{ ok: false, error: { code: "invalid" } }` with no search call. `q=ultra` with no limit/offset calls the mocked service with `{ facets: {}, limit: 10, offset: 0, ruleset: "standard", text: "ultra" }`; explicit `limit=25&offset=20` passes through. Success mocked response with `matchKind: "near"`, `didYouMean: ["Ultra Ball"]`, `totalMatching: 12`, `results: [fixture]` returns `{ ok: true, mode: "cards", results, totalMatching: 12, matchKind: "near", didYouMean: ["Ultra Ball"], textFacetsParams: "" }` without parsed fields; service failure returns unavailable envelope. Fails before: schema rejects mode only via literal two values/default 50, response lacks fields.
9. **(web route) `/api/card-names` envelopes:** flag off returns disabled envelope, 200 `no-store`, pool never called; flag on with mocked `StandardCardPoolLive` fake returning unsorted duplicate names including `Grass Energy` calls `get({ includeBasicEnergy: true, ruleset: "standard" })` and returns `{ ok: true, names: sortedDedupedNames }` with only the `ok`/`names` keys and `Cache-Control: no-store`; pool failure returns `{ ok: false, error: { code: "unavailable" } }`, 200 `no-store`; payload assertion measures `Buffer.byteLength(JSON.stringify(body))` for the fixture and confirms names are the only data values, with the recorded byte count kept in verification evidence (test fixture size recorded; full-pool size measured during implementation verification). Fails before: route absent.
10. **(web client) Name fetch cache/failure:** `loadBuilderCardNames` fetches `/api/card-names` once across concurrent and sequential calls; resolves parsed names; clears cache on rejection, non-OK, malformed body, or disabled envelope so the next call refetches; `resetBuilderCardNamesCacheForTests` clears it. Fails before: file absent.
11. **(ui) Combobox primitive:** renders textbox with accessible name and option list; typing calls `onInputChange`; ArrowDown/ArrowUp move highlight; Enter calls `onSelect(option)` with the highlighted option and does not select when no option matches; Escape closes; clicking selects; disabled disables input; loading shows spinner/`Loading suggestions…`; emptyMessage appears when options empty and message supplied; pass-through filtering shows and selects punctuation-folded option matches (`inputValue="professors research"` with option `Professor's Research`, `"farfetchd"` with `Farfetch'd`, `"ultra-ball"` with `Ultra Ball`); input className includes text/bg/placeholder/border/ring/disabled tokens from the primitive contract. Story file exists and `build-storybook` succeeds. Fails before: primitive absent.
12. **(builder components) Single mode and Card Search link:** rendering `BuilderSearchPanel` shows one search input with accessible name `Search cards by name, set, or number`, no `Function` button, no Clear search action, and link `Looking for what a card does? Try Card Search` with `href="/toolbelt/card-search"`, `target="_blank"`, `rel="noreferrer"`; typing `Ultra Ball` makes zero search fetches; explicit Search requests `/api/card-search?...mode=cards...limit=10...offset=0...q=Ultra+Ball...`; existing loading/disabled/error/Retry/superseded behavior remains. Fails before: mode toggle/materialized state/fixed 25 exists.
13. **(builder components) Filter dialog preserved without locks:** `BuilderFilterDialog` applies regulation H/I/J/No mark and comma rarity to `onApply`; Function chips still emit `{ functions: new Set([{function:"heal"}, ...]) }`; no `onClearSearch`/`textFacets` props and no locked controls/Clear search callout. Existing locked-control test is removed; filter UI remains composed from primitives. Fails before: lock props exist.
14. **(builder components) Near-match UI:** mocked response `{ ok:true, mode:"cards", matchKind:"near", didYouMean:["Ultra Ball"], results:[makeResult()], totalMatching:1, textFacetsParams:"" }` for query `ultrra ball` renders Callout title `No exact matches for “ultrra ball”`, text `Showing close matches for “ultrra ball”.`, `Did you mean:` and a button `Ultra Ball`; clicking the button fetches with `q=Ultra+Ball` and resets offset; a literal response with `didYouMean: []` renders neither hint nor did-you-mean button. Fails before: near hint absent.
15. **(builder components) Show more paging and snapshot:** mock first response 10 rows with `totalMatching: 12`, `matchKind:"literal"`; renders `Top 10 of 12 cards` and `Show more`; clicking requests URL with `limit=10&offset=10&q=...` and same facets; mocked second response 2 rows appends them, shows 12 rows, hides Show more. Starting a new submit resets offset to 0 and replaces results. After a search with `q=ultra` and no facets, typing `ball` and applying a category filter without submitting, then clicking Show more, the request still uses `q=ultra` and empty facets from the submitted snapshot at `offset=10`. A failed page response keeps the existing 10 rows and shows `Could not load more cards` with Retry. Clicking Retry keeps the Callout mounted while pending, renders Retry with `isLoading` and disabled (and top Show more also `isLoading`/disabled), and requests the same offset again; resolving success clears the Callout (`loadMoreError`) and appends rows; failing again leaves the Callout mounted with Retry re-enabled. A malformed page body behaves as a page error and does not append; a disabled page envelope calls `onDisabled`; a superseded page response does not append; submitting a new search while Show more is pending aborts it, resets loading/error state, and ignores its late response. Fails before: fixed 25/no paging.
16. **(builder components) Autocomplete name flow:** `loadBuilderCardNames` mocked resolves `["Ultrra Ball", "Ultra Ball", "Ultra Ball ex"]` (index/helper filters); typed 1 character shows no options/popover; typing `ultra` shows capped name-only options via Combobox; typing more characters does not call `loadBuilderCardNames` again; ArrowDown then Enter (or clicking an option) sets input value to `Ultra Ball` and issues one search request with `q=Ultra+Ball`, `limit=10`, `offset=0`; no printing suggestion row. Folded-query test: names include `Professor's Research`; typing `professors research` shows that option through the Combobox pass-through filter and selecting it searches `q=Professor's+Research`. On loader rejection, typing and explicit search still work with no suggestions. Fails before: no suggestions.
17. **(builder components) Analytics payload and attempts:** stub `window.umami = { track: vi.fn() }`. Successful non-empty response emits `builder-search` with exactly `{ outcome:"success", resultBucket:"1-10", durationBucket, match:"literal" }`; empty response emits `outcome:"empty"`, `resultBucket:"0"`; unavailable/malformed/network emits `outcome:"error"`, `resultBucket:"0"`, `match:"none"`; disabled emits `outcome:"disabled"`, `resultBucket:"0"`, `match:"none"`; near response emits `match:"near"`. Selecting a suggestion emits one event for its attempt; initial error then Retry emits two events (error then success); Show more and Show-more Retry emit no `builder-search`; a superseded/in-flight aborted attempt emits nothing. Serialized payloads never contain the typed query or card name. Fails before: no events.
18. **(builder analytics helper/route) Buckets and add events:** `resultCountBucket` boundaries `0 -> "0"`, `1/10 -> "1-10"`, `11/50 -> "11-50"`, `51 -> "51+"`; `durationBucket` boundaries `0/99 -> "lt100"`, `100/499 -> "100-500"`, `500/1499 -> "500-1500"`, `1500 -> "gt1500"`; `trackBuilderCardAdd` emits `builder-card-add` with `added`/`incremented`/`copy-limit`/`unaddable`. Deck route harness: click Add on a result tracks `builder-card-add` with `outcome:"added"` (second click `incremented`); payload contains no card name/ref. Fails before: no helper/events.
19. **(E2E) Workshop Playwright:** add `**/api/card-names**` deterministic mock for every builder test and add `matchKind`/`didYouMean` to all search mocks. Update builder search test to assert search request has `limit=10`; add autocomplete test typing `ultra`, choosing `Ultra Ball` suggestion, and asserting search request `q=Ultra+Ball` plus result row; add Show more test with 10 first-page results and `totalMatching: 11`, asserting Show more requests `offset=10`, appends the 11th row, then hides; existing unsaved-save, disabled fallback, paste, mobile, and Track return tests stay green. Fails before: mocks/requests differ.

## Verification commands

Run inside the ticket worktree after each slice as applicable; final state must pass all gates:

- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter @pokedojo/db test`
- `pnpm --filter @pokedojo/ui test`
- `pnpm --filter @pokedojo/ui build-storybook`
- `pnpm --filter web test`
- `pnpm --filter web test -- app/features/workshop/api-card-search-route.test.ts app/features/workshop/api-card-names-route.test.ts app/features/workshop/builder/builder-components.test.tsx app/features/workshop/builder/card-names.test.ts app/features/workshop/builder/search-analytics.test.ts app/features/workshop/workshop-deck-route-component.test.tsx`
- `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop tests/e2e/workshop.spec.ts --workers=1`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- Mandatory payload comparisons: from a populated `limit=10` versus `limit=25` route fixture using the same result set (or a local dev `/api/card-search` GET when seeded data is available), record the JSON byte sizes in PR/spec evidence and compare against the discovery baseline `10,480` bytes for 10 rows and `27,552` bytes for 25 rows; do not close Slice 3 without the recorded comparison. Also record the `/api/card-names` response byte size (route fixture or local `/api/card-names` GET) in PR/spec evidence and confirm the payload is names-only; do not close Slice 4 without the recorded size.

Expected: all tests and typechecks pass; new tests fail on the pre-change code; E2E mocks deterministic with no network to `/api/card-names`; Storybook builds.

## Docs and generated updates

- New spec `docs/specs/2026-12-25-deck-builder-search.md` records the reversals of plan line 149 (builder Function mode) and plan line 128 (server-only no client index), plus the name-only index and paging/analytics contracts. Do not edit `docs/plans/2026-12-23-deck-builder.md` or prior dated specs (`docs/specs/2026-12-23-deck-builder*.md`, `docs/specs/2026-12-24-deck-builder-review-*.md`, `docs/specs/2026-09-18-card-search-v2.md`) to rewrite history; this spec is the current amendment for builder search.
- Update `docs/INDEX.md`: Deck Workshop feature row `:62` links the new spec; add a Technical Specs table row for `Streamline Deck Builder Search` (`2026-12-25`, Implemented once shipped, Lab).
- Update `docs/agents/ui-guidelines.md` primitive inventory table with the new `Combobox` primitive and its contract summary.
- No generated files, Firestore schemas, migrations, seed data, Pulumi, or release-note files change. No ADR or GLOSSARY file is created.

## Rollback and stop points

- Roll back by reverting the change; no stored data or migrations exist. The builder can fall back to paste editing through `card-search` flag off; `/toolbelt/card-search` and `CardFunctionSearch` remain available independently.
- Stop and return to planning if the builder or `/toolbelt/card-search` behavior diverges from the approved plan, if `CardBuilderSearchResponse` changes `CardFunctionSearchResponse` or `CardFunctionSearch`, if fuzzy results mix into strict results or ignore facets, if Show more mixes live input/filter edits into a submitted snapshot, if name suggestions include set codes/numbers or direct-add a printing, if `/api/card-names` includes non-Standard/duplicate/non-name data, if any analytics payload includes raw query text/card names/card ids/set codes/printing refs, or if a required test/verification gate or payload comparison is missing.

## Open gaps

None. The approved plan settles all behavior, scope, and interface choices; implementation must follow this spec without new design decisions.
