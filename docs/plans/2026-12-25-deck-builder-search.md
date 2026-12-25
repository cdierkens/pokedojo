---
title: Streamline deck builder search
status: active
date: 2026-12-25
---

# Streamline deck builder search

## Ticket

Issue [#587](https://github.com/cdierkens/pokedojo/issues/587): `feat(web): streamline deck builder search` (P1, L, Main board, In progress). One ticket bundles all five selected discovery candidates.

Problem: the shipped Workshop deck builder search (PR #582) has five linked gaps. Function mode duplicates Card Search and carries the only Gemini/Vertex path into the builder; literal search has no typo tolerance; results always request 25 printing rows with no paging; there is no autocomplete or suggestion UI; and no builder search analytics exist.

Intended outcome: one fast literal search mode, forgiving matching with a did-you-mean fallback, a 10-row default window with Show more paging over printing rows, instant name suggestions from a compact Standard name index, and bucketed non-sensitive search analytics.

Done criteria from #587: Function mode and its materialized state are gone from the builder while the deterministic Function filter, Card Search link, and `/toolbelt/card-search` remain; `/api/card-search` is Cards-only and handles `mode=function` with tests; typo-tolerant matching and did-you-mean are covered by logic and component tests; default results are about 10 with shown/total, Show more paging resetting on new queries, and payload/scroll improvement confirmed; name autocomplete has keyboard navigation, min 2 characters, capped suggestions, a new reusable primitive with tests, and no per-keystroke server requests; builder search analytics are bucketed and tested without raw query text or card names; `pnpm lint`, `pnpm typecheck`, `pnpm test`, and Workshop Playwright pass; docs record the reversed decisions.

Ticket text override pending approval: issue #587's intended-outcome autocomplete bullet still says suggestions cover card names, set codes, collector numbers, and set names; its autocomplete done criteria still mention set codes/numbers; and its manual QA says Enter adds or selects a printing. The 2026-12-25 human decision narrows suggestions to name-only card names that fill the query and immediately run the search, with the player selecting the printing from results. After plan approval, update #587's intended-outcome autocomplete bullet, autocomplete done criteria, and manual QA steps to match this plan; the analytics note "mode while any mode exists" resolves to omitting mode because Function mode is removed and no mode remains. No other ticket criteria change.

Ticket worktree: branch `feat/587-deck-builder-search`, path `.worktrees/feat-587-deck-builder-search` (created from `origin/main` at `29947c49`). Discovery: `docs/discoveries/2026-12-24-deck-builder-search.md`; discovery report `docs/reports/discover-2026-12-24-deck-builder-search.report.json`; challenge round 5 pass at confidence 91.

## Scope and non-goals

In scope:

- Remove builder Function mode and its materialized query state, parsed facet badges, lock callout, and Clear search action. Keep Cards literal search, the deterministic 24-verb Function filter, and a link to `/toolbelt/card-search` that opens in a new tab.
- Make `/api/card-search` Cards-only and remove its dependency on `CardFunctionSearch` / Gemini / Vertex. Reject `mode=function` (and any mode other than absent/`cards`) with the normal invalid envelope.
- Fold accents, punctuation, and whitespace in literal matching; when strict matching yields zero cards, run a bounded typo-tolerant name fallback that returns near-match printing rows plus a did-you-mean hint with name buttons.
- Default result pages to 10 printing rows. Add offset support so Show more appends the next 10 rows, keeps shown/total clear, and resets on a new submit.
- Add a reusable `Combobox` primitive to `packages/ui`, then wire name-only autocomplete into the builder. Selecting a suggestion fills the exact card name and immediately runs the search so the player picks the printing variant from the results.
- Serve a compact deduped Standard name list from a loader-only route built from the cached Standard pool (including basic Energy). Fetch it once when the builder mounts and cache it for the session. No per-keystroke server requests.
- Track `builder-search` and `builder-card-add` analytics with bucketed, non-sensitive payloads.

Out of scope:

- Rate limiting or gating `/toolbelt/card-search`, which still calls `CardFunctionSearch` on its loader. Track separately.
- Name-level result rollup with a printing chooser (rejected in `docs/plans/2026-12-23-deck-builder.md:168`; printing rows stay mandatory).
- Changing `/toolbelt/card-search` search behavior, ordering, or its semantic search.
- LLM typo correction, LLM autocomplete, or search-on-every-keystroke against `/api/card-search`.
- Non-Standard, Expanded, GLC, or open-ruleset search; paste fallback behavior stays unchanged.
- Set-code, collector-number, or set-name suggestions in the autocomplete list. Those still work in explicit search.
- Raw query text, card names, or card ids in analytics.

## Behavior and systems model

### Actor and surfaces

A Workshop player editing a Standard deck on the Build tab types in the builder search. The panel owns the query, active clicked facets, open filter dialog, current results, pagination state, autocomplete suggestions, and analytics timing. Adding a card flows through the existing deck draft `addPrinting` path and save guard. The deck route remains the owner of the draft, unsaved dialog, and save.

### Search flow

1. Idle: helper copy explains search by card name, set code, and collector number, with a link `Looking for what a card does? Try Card Search` to `/toolbelt/card-search` in a new tab (`target="_blank"` with `rel="noreferrer"`). There is no mode toggle.
2. Typing 2+ characters: local name suggestions appear from the session-loaded name index, filtered case/accent/punctuation-insensitively. Minimum 2 characters, at most 8 suggestions, prefix matches before substring matches, original display casing. No network request per keystroke. If the index is still loading or failed, search still works with no suggestions.
3. Explicit submit (Search button or Enter with no suggestion chosen, or entering text and submitting): abort any in-flight search, reset results/offset, request `/api/card-search?mode=cards&limit=10&offset=0` with the query and clicked facets. Pending shows the existing searching state and disables controls as today.
4. Selecting a name suggestion: set the query input to the exact card name, close the suggestion list, and immediately run the same search flow (reset offset, 10-row page) so all printing variants render as result rows for the player to choose.
5. Result states: strict results, near-match fallback results, empty, error/disabled, and Show more states.
   - Strict results: count via existing `ResultCount` (`Top X of Y cards` when more remain), printing rows with Add and Details, unchanged add/copy-cap behavior.
   - Near-match fallback: shown only when strict matching found zero cards. A `Callout` says no exact matches were found and lists up to three suggested card names as buttons. Clicking a suggestion sets the query to that name and runs a fresh search. Near-match printing rows render below and can be added normally.
   - Empty: existing `EmptyState` (`No matches for ...`) when neither strict nor near matches exist.
   - Error/disabled: existing inline `Callout` with Retry for unavailable; disabled envelope still flips the builder to paste fallback.
   - Show more: when shown rows are fewer than `totalMatching`, render a `Show more` button. It requests the same submitted snapshot (submitted `q` and clicked facets captured at the last submit) with `offset = shown count` and `limit = 10`, and appends the next 10 rows, ignoring superseded responses. Editing the input or applying filter dialog changes after a search only stages the next submit; it does not change the submitted snapshot, so Show more and Retry keep paging the displayed results until a new submit replaces the snapshot and resets offset to 0. Pending disables the button with `isLoading`; a page failure shows an inline error with Retry using the same snapshot and offset without discarding already shown rows. Hide when all rows are shown. Reset to page one on any new submit or suggestion click.
6. Function filter stays in `BuilderFilterDialog` unchanged as the deterministic function selector. Text-derived lock behavior, `textFacets`, `onClearSearch`, and parsed facet chips are removed because there is no LLM parse.

### Matching and response contract

- Pure `packages/logic` helpers own literal normalization, strict matching, near matching, and name-suggestion ranking, so server search and client autocomplete share normalization.
- Normalization: Unicode NFKD diacritic fold, lowercase, punctuation treated as whitespace/hyphen or possessive apostrophe removed, whitespace collapsed. Strict token matching keeps existing AND semantics across normalized name, set name, live code, raw/canonical collector number, and search tokens, plus exact-match boost for ordering.
- Strict matching always runs first. If it returns at least one card, near matching is not used. If it returns zero cards, near matching scans the pool with the same facets and matches query tokens against card name tokens with bounded Levenshtein distance (short tokens exact, 4 to 5 characters allow distance 1, 6+ allow distance 2). Rank near matches by total token distance ascending, then the existing printing tie-breakers.
- `CardBuilderSearch` returns a builder-specific `CardBuilderSearchResponse` defined in `packages/logic/src/deck-builder/types.ts`: it extends the shared `CardFunctionSearchResponse` with required `matchKind: "literal" | "near"` and `didYouMean: readonly string[]` (up to three unique card names from near matches, empty for literal/empty). The shared `CardFunctionSearchResponse` type, `CardFunctionSearch`, and `/toolbelt/card-search` stay untouched. `totalMatching` remains the count of rows matching the chosen tier before paging. Facets always apply to both tiers. Near matching never calls parser/embedding/Vertex. The builder client response guard validates the builder envelope including `matchKind` and `didYouMean`.
- `/api/card-search` keeps the normal JSON envelope and `Cache-Control: no-store`. Query schema: `limit` optional int 1..100 default 10, `offset` optional int >= 0 default 0, `q` string default empty, `mode` optional; only absent or `cards` accepted, `function` and other values return `{ ok: false, error: { code: "invalid" } }`. Success response keeps `mode: "cards"`, returns paged `results`, `totalMatching`, additive `matchKind` and `didYouMean`, and empty `textFacetsParams`. Expected failures remain HTTP 200 envelopes.
- `CardBuilderSearch` query no longer carries Function mode, materialized text facets, tilt, vector text, or `unique`. `CardBuilderSearchDeps` drops `functionSearch`; `CardBuilderSearchLive` provides the shared pool and `CardFunctionQueriesLayer` only. Cards matching still uses `CardFunctionQueries.listAll()` for matched entries and the deterministic functions facet; that is Firestore classification data, not an LLM call.
- Standard pool stays the existing TTL-cached pool with `includeBasicEnergy: true` and `ruleset: "standard"`.

### Name index contract

- New loader-only route `/api/card-names` (candidate file `apps/web/app/routes/api.card-names.ts`) checks the `card-search` flag using `isEnabled`. Flag off returns the same disabled envelope shape. Success returns `{ ok: true, names: string[] }`, a sorted, deduped list of card names from `StandardCardPool.get({ includeBasicEnergy: true, ruleset: "standard" })`.
- Compact payload is names only. No ids, printings, images, effects, or set data. Response uses `Cache-Control: no-store`; the client holds a module-level session promise cache so the builder fetches it once and does not refetch per keystroke or remount. A failed fetch clears the cache so a later mount can retry; suggestion absence never blocks explicit search.
- Client suggestion helper is pure and lives in `@pokedojo/logic`: minimum 2 normalized characters, normalized substring/prefix match, dedupe, prefix-first then alphabetical ordering, capped at 8 results.

### `Combobox` primitive

- Add `Combobox` to `packages/ui/src/components/` built on `react-aria-components` (already a `packages/ui` dependency), exported from `packages/ui/src/index.ts`. It owns input/listbox semantics, `aria-activedescendant`, ArrowUp/ArrowDown highlight, Enter to choose the highlighted option, Escape to close, click to choose, disabled/pending states, free-text input with optional custom values, and a no-results/loading slot.
- Complete control contract: semantic surface/text/border/ring/disabled tokens, accessible label via existing field/label patterns, theme-token listbox surface, focus-visible ring, and no hand-rolled dropdown in the builder. Add a Storybook story and component tests.

### Add flow and analytics

- Selecting a suggestion only fills and searches; it never adds a printing. A printing is added only from a result row through the existing Add button and `handleAdd`, preserving copy-limit and unaddable rules.
- `track` from `apps/web/app/lib/analytics.ts` records client events:
  - `builder-search`: emitted exactly once per unique user-initiated search attempt when its latest request settles: explicit submit, name-suggestion selection (which launches a search), and initial-search Retry each emit once for their own attempt. An attempt superseded/aborted before settling does not emit. Show more and a Show-more page-retry do not emit. Duration starts when the attempt is launched (submit/selection/retry) and ends when that attempt settles. Payload `outcome` (`success` with rows, `empty` with zero, `error` for unavailable/malformed/network, `disabled`), `resultBucket` (`0`, `1-10`, `11-50`, `51+` using `totalMatching` or 0 for failures), `durationBucket` (`lt100`, `100-500`, `500-1500`, `gt1500` ms), and `match` (`literal`, `near`, or `none` for failures). No query text, card names, card ids, set codes, or printing refs.
  - `builder-card-add`: emitted from the add handler with outcome (`added`, `incremented`, `copy-limit`, `unaddable`). No card names or printing refs.
- Privacy notice already covers actions and usage measurements; bucketed metadata stays within it and needs no notice change.

### Failure and recovery paths

- Search network failure/malformed body: existing unavailable `Callout` + Retry; analytics outcome `error`.
- `disabled` envelope: existing paste fallback and panel callback unchanged; analytics outcome `disabled`; name index fetch sees disabled and stops offering suggestions.
- Name index request failure: suggestions silently absent, explicit search unaffected, retry available on a later mount.
- Index data missing/stale within the 1-hour pool TTL: suggestions may lag new ingest until TTL expiry; explicit server search is still authoritative and fresh on the same TTL.
- Show more failure: keep existing rows, show inline error with Retry for that offset.
- Typo fallback with filters: facets apply before tier selection, so a near match that does not pass facets stays hidden.
- No result regression: `/toolbelt/card-search` code and `CardFunctionSearch` behavior are untouched.

## Approach and tradeoffs

Chosen approach: make the builder's Cards search the single fast path, improve it with shared pure matching helpers, paged server results, a small name-only client index for typing suggestions, a real UI combobox primitive, and privacy-safe analytics.

Why it fits:

- Function mode is the only builder path to Gemini/Vertex and duplicates the dedicated Card Search page. Removing it deletes mode state, lock logic, and an LLM failure surface while keeping deterministic function filtering, which is just classification data.
- Keeping the full search server-side preserves one search logic owner for ranking, filtering, and result rows. Only the lightweight name suggestion list moves client-side, which reverses the "no client index" plan line 128 decision in the narrow way the ticket requires.
- Name-only suggestions let the index stay a few dozen KB uncompressed/compressed and let the existing printing result list remain the single place a variant is chosen. The server remains authoritative for matching; one normalization module in `packages/logic` is shared by both sides so the rules do not drift.
- A dedicated `/api/card-names` loader route reads the already TTL-cached shared Standard pool, stays fresh without a committed artifact or CI drift check, and costs one background fetch per builder session. The client caches it so typing stays instant.
- Offset paging over sorted printing rows avoids reloading the first 10 rows on Show more and keeps `totalMatching` exact. The 10-row default matches the quick-lookup use case and cuts default payload from 27.5 KB to about 10.5 KB at 25 to 10.
- Strict-only fuzzy fallback avoids polluting good searches with noisy near matches while removing typo dead ends. The did-you-mean name buttons give a clear path back to the intended card.

Main tradeoffs:

- Removing Function mode adds one hop to Card Search; opening it in a new tab avoids triggering the builder's unsaved-changes dialog and losing draft state.
- A name-only index cannot suggest set codes or numbers; explicit search still covers them, and the ticket human decision accepts that simplification.
- `/api/card-names` pays the Standard pool load on the first builder session when the server cache is cold. It is fetched once and non-blocking; if slow or failed, search still works without suggestions.
- Fuzzy fallback can surface wrong cards for very short names; thresholds and strict-first gating limit it, and the UI clearly labels near matches rather than pretending they are exact.
- Offset paging and Show more add client state that must reset cleanly on every new query and guard against stale responses.
- A new `Combobox` primitive adds maintenance surface, but it is required by UI guidelines and reusable beyond this panel.
- Analytics buckets lose raw query insight; privacy and the ticket's no-raw-text rule outweigh the lost detail.

## Decisions

Human decisions (settled with Chris on 2026-12-25):

- **Scope:** all five discovery candidates in one ticket (#587).
- **Function mode removal:** remove natural-language Function mode from the builder; keep the deterministic Function filter and a Card Search link opening in a new tab. `/api/card-search` becomes Cards-only and handles `mode=function` cleanly.
- **Autocomplete behavior:** suggestions are name-only, not printing-level; picking a name fills the query and immediately runs the search so the player chooses the specific printing variant from the result list. This overrides #587's intended-outcome autocomplete bullet, autocomplete done criteria, and manual QA text about set codes/numbers/set names and Enter selecting a printing; update those ticket fields after plan approval. The analytics "mode while any mode exists" wording resolves to omitting mode since Function mode is removed and no mode remains.
- **Name index delivery:** compact deduped name list from the cached Standard pool, fetched once by a loader-only JSON route and cached for the session; no committed artifact, no per-keystroke server requests.
- **Typo handling:** strict normalized matching first (accents/punctuation folded); near-match printing results and did-you-mean name buttons only when strict matching returns zero cards; near matches never mix into a strict result set; zero LLM.
- **Analytics:** `builder-search` and `builder-card-add` events with bucketed metadata and no raw query text or card names.

Agent decisions (routine, reversible, or required by existing conventions):

- **Paging:** offset-based paging with page size 10, route default limit 10, Show more appends the next 10 printing rows, existing `ResultCount` stays, state resets on a new submit or suggestion selection. Printing-level rows remain mandatory.
- **API compatibility:** `/api/card-search` accepts omitted or `mode=cards`, rejects `mode=function` and other values as `invalid`, keeps the success envelope with `mode: "cards"` and `Cache-Control: no-store`. Remove Function-only fields and the `CardFunctionSearch` dependency from the builder service; leave `/toolbelt/card-search` untouched.
- **Name index route:** `/api/card-names`, flag-gated, no-store headers, names-only sorted deduped array including basic Energy names; client module cache; suggestion rules min 2, cap 8, prefix-first, normalized.
- **Combobox primitive:** add to `packages/ui` first on `react-aria-components`, with Storybook story and tests; composer rule remains no hand-rolled controls.
- **Matching thresholds:** normalized token matching; near fallback thresholds short exact, 4 to 5 chars distance 1, 6+ distance 2; near ranking by total distance then existing printing order; `didYouMean` top 3 unique names.
- **Analytics buckets:** result buckets `0`/`1-10`/`11-50`/`51+`, duration buckets `lt100`/`100-500`/`500-1500`/`gt1500`, ignore superseded/aborted requests, skip Show more.
- **Docs:** record the reversals of plan line 128 (server-only search) and line 149 (builder Function mode) in the new plan/spec and `docs/INDEX.md`; do not rewrite the dated accepted plan `docs/plans/2026-12-23-deck-builder.md`. No new GLOSSARY term or ADR; the decisions are reversible and already captured here and in the spec/report trail.
- **Follow-up:** rate limiting `/toolbelt/card-search` remains a separate ticket, not folded in.

## Rejected alternatives

- **Printing-level autocomplete that adds a printing directly:** rejected by Chris; name-only suggestions that fill the query and let the player select the variant in results is simpler and keeps one printing selection surface.
- **Committed generated index artifact with an ops command:** rejected for now; it needs regeneration and CI drift checks on every ingest change. The cached-pool loader route stays fresh without extra release steps.
- **Per-keystroke suggestion endpoint or debounced server filtering:** rejected because latency multiplies traffic and warm requests already cost 130-190 ms (cold 5.27 s). One session fetch supports instant local filtering.
- **Set codes, collector numbers, and set names as suggestion rows:** rejected by Chris; explicit search keeps supporting them, and name-only data keeps the index compact.
- **Always mixing fuzzy matches after strict matches:** rejected because near matches would add noise to successful searches and complicate ranking/paging; fallback only on zero strict matches is predictable.
- **Fuzzy-only suggestion chips with no near-match result rows:** rejected because a near-match printing row lets the player add the intended variant in one step; chips remain as an additional shortcut.
- **Keeping `mode=function` in `/api/card-search` while hiding the UI:** rejected because the public LLM path and maintenance burden remain; Card Search owns semantic search.
- **Hard-capping results at 10 without Show more:** rejected because broad searches need a path to more printings without dumping 25+ rows by default.
- **Name-level result rollup with a printing chooser:** rejected earlier in `docs/plans/2026-12-23-deck-builder.md:168`; keep exact printing rows.
- **Hand-rolling a suggestion dropdown in the builder:** rejected by UI primitive-first rules; add the shared `Combobox` primitive first.
- **Folding `/toolbelt/card-search` rate limiting into this ticket:** rejected because it is a different surface and the discovery keeps it separate.

## Repo facts

- Worktree base `origin/main` is `29947c49` (`test(web): raise vitest timeout for slow UI tests (#586)`); branch `feat/587-deck-builder-search`; path `.worktrees/feat-587-deck-builder-search`. Baseline on this worktree: `pnpm typecheck` passed 11 tasks; `pnpm test` passed 11 packages, including web 86 files / 748 tests, logic 91 / 673, db 38 / 331, types 15 / 121.
- Discovery: `docs/discoveries/2026-12-24-deck-builder-search.md` (selection records #587). Discovery report `docs/reports/discover-2026-12-24-deck-builder-search.report.json`; round 5 challenge pass at confidence 91, no findings, no missing audits.
- Prior builder plan: `docs/plans/2026-12-23-deck-builder.md:128` server search decision, `:144` printing-level rows, `:149` two search modes, `:168` rejected name rollup. Active builder spec: `docs/specs/2026-12-24-deck-builder-review-3.md`. Card Search v2 client index deferral: `docs/specs/2026-09-18-card-search-v2.md:27-31`.
- Builder panel: `apps/web/app/features/workshop/builder/BuilderSearchPanel.tsx` owns mode toggle/state (`:33-50`, `:104-129`, `:170-186`, `:190-217`, `:248-280`), fixed `limit=25` (`:140`), explicit submit (`:131-155`, `:209-236`), result count/list (`:303-315`). `BuilderFilterDialog.tsx` owns text-lock props/callout (`:20-27`, `:57-66`, `:163-175`, `:340-347`) and deterministic Function chips (`:326-334`). `BuilderResultList.tsx` renders printing rows and add-disabled reasons.
- API route: `apps/web/app/routes/api.card-search.ts` has `mode` schema (`:11-18`), flag check (`:25-33`), Cards/Function query branches (`:58-77`), success envelope (`:104-118`). Route tests: `apps/web/app/features/workshop/api-card-search-route.test.ts`.
- Builder search service: `packages/db/src/queries/card-builder-search.ts` has `CardBuilderSearchDeps` with `functionSearch` (`:48-53`), Function delegation (`:92-99`), entries TTL cache (`:68-83`), pool `includeBasicEnergy: true` (`:101`), `limit ?? 50` (`:105`), sort/slice (`:111-118`). `CardBuilderSearchLive` pipes `StandardCardPoolLive`, `CardFunctionSearchLive`, `CardFunctionQueriesLayer` (`:216-220`). Tests: `packages/db/src/queries/card-builder-search.test.ts`.
- Literal matching: `packages/logic/src/deck-builder/literal-search.ts` (`matchesLiteralCardQuery` `:74-92`, `isExactLiteralMatch` `:62-71`, printing ordering `:44-59`). Tests: `literal-search.test.ts`. Shared Standard pool: `packages/db/src/queries/standard-card-pool.ts` (TTL 1h, `includeBasicEnergy`). `CardFunctionQueries.listAll()` provides entries for Cards matchedEntries/functions facet.
- Card Search page: `apps/web/app/routes/toolbelt.card-search.tsx` still calls `CardFunctionSearch` on its loader (`:55-90`), out of scope. Feature flag `card-search` defaults on in `apps/web/app/lib/feature-flags.server.ts`.
- UI inventory: `packages/ui/src/index.ts` exports `Input`, `Select`, `Field`, `Label`, `Button`, `Badge`, `Callout`, `Dialog`, `ConfirmDialog`, `ToggleChipGroup`, `RangeInput`, `Checkbox`, `ResultCount`, `Skeleton`, `EmptyState`, `CardFace`, `Image`, and others; no combobox/autocomplete primitive. `packages/ui/package.json` already depends on `react-aria-components` `^1.17.0`. `ResultCount` props are `{ shown, total }`. `ui-guidelines.md` requires a Storybook story and test for a new primitive; `ToggleChipGroup`, `Dialog`, `Checkbox` are existing react-aria patterns.
- Analytics: `apps/web/app/lib/analytics.ts` (`track(event, data)`); existing calls in `apps/web/app/features/workshop/ImportExportButtons.tsx`, `AddGameForm.tsx`, `toolbelt.workshop._index.tsx`, `toolbelt.workshop.$deckId.$gameId.tsx`, auth; zero calls under builder. Privacy page (`apps/web/app/routes/privacy.tsx:70-72`) lists analytics categories/actions and says search query strings are excluded from stored page paths.
- E2E: `apps/web/tests/e2e/workshop.spec.ts` mocks `**/api/card-search**` at `:227`, `:350`, `:439`; `workshop` Playwright project uses emulated Firestore with no seeded card catalog, so builder search and `/api/card-names` responses must be mocked deterministically. Explicit submit test at `:293-317` asserts typing does not search.
- Builder component tests: `apps/web/app/features/workshop/builder/builder-components.test.tsx` covers explicit submit (`:388-400`), Function mode abort/Clear/materialization (`:418-525`), filter lock (`:599-626`). Deck route component harness: `apps/web/app/features/workshop/workshop-deck-route-component.test.tsx`. Docs index feature row: `docs/INDEX.md:62`.
- Card facts for manual QA must be checked against the registry (`pnpm ops cards`) or fixtures; do not assert card text from memory. Live 2026-12-24 checks in the discovery showed `ultrra ball` and `profesor research` returning zero matches, and 10/25/100-row payloads of 10,480 / 27,552 / 106,104 bytes.

## Planning lenses

- **Lenses:** UI (builder search panel and filter dialog changes, result list/near-match hint, combobox primitive with story/test, loading/empty/error/disabled states, mobile layout, semantic tokens), API (`/api/card-search` query/response contract and mode rejection, offset paging, additive match fields, new `/api/card-names` loader route, disabled/invalid/unavailable envelopes), data (shared cached Standard pool read including basic Energy, pure normalization/fuzzy/name-index helpers in logic, no Firestore schema migration or writes, client analytics buckets). Triggers: `apps/web/app/features/workshop/builder/`, `apps/web/app/routes/api.card-search.ts`, new `apps/web/app/routes/api.card-names.ts`, `packages/db/src/queries/card-builder-search.ts`, `packages/db/src/queries/standard-card-pool.ts`, `packages/logic/src/deck-builder/`, `packages/ui/src/components/`, `apps/web/app/lib/analytics.ts`.
- **Reused pieces:**
  - UI: `BuilderSearchPanel.tsx` (simplified single-mode panel, paging and suggestion wiring), `BuilderFilterDialog.tsx` (keep deterministic facets, remove lock props), `BuilderResultList.tsx` (printing rows and Add), `ResultCount` (`shown`/`total`), `Button`/`Callout`/`EmptyState`/`Skeleton`/`Badge`/`Field`/`Input`/`Dialog`; existing react-aria patterns in `packages/ui` (`ToggleChipGroup`, `Dialog`, `Checkbox`) for the new `Combobox`; existing `Link` usage in `toolbelt.workshop.$deckId._index.tsx`. Loading/empty/error expectations: existing searching skeleton, empty state, inline Retry Callout, disabled fallback, Show more loading/retry, suggestion loading/empty handled inside the combobox.
  - API: existing loader-only `api.card-search.ts` JSON envelope with Effect Schema query decode, `isEnabled` flag guard, `Cache-Control: no-store`, and `api-card-search-route.test.ts` pattern; reuse `CardBuilderSearch` service and `StandardCardPool` for `/api/card-names`; reuse `parseSearchParams`/`facetsToParams` for clicked facets (builder Cards mode ignores `p*`/`m`/`t`/`v`). Compatibility notes: remove Function-only query fields/dependency; cards responses gain additive fields; route still accepts absent `mode`, rejects `function` with invalid; `/toolbelt/card-search` and `CardFunctionSearch` untouched.
  - Data: `StandardCardPool` TTL cache (`includeBasicEnergy: true`, `ruleset: "standard"`), `CardFunctionQueries.listAll` entries cache, `derivePrintingIdentity`/`toPrintingInfo`, `SET_CATALOG`, `packages/logic/src/deck-builder/` pure helpers, `apps/web/app/lib/analytics.ts` `track`. No persistence or migration: deck drafts/versions unchanged.
- **Missing shared pieces:**
  - UI: reusable `Combobox` primitive in `packages/ui/src/components/` with keyboard nav, listbox ARIA, disabled/loading/empty slots, tokens, Storybook story, and tests. Early slice: **Slice 4**, first task before builder wiring. Verification: `pnpm --filter @pokedojo/ui test` and `pnpm --filter @pokedojo/ui build-storybook`; docs: update primitive inventory in `docs/agents/ui-guidelines.md` if listing changes.
  - API: `/api/card-names` loader-only route + compact names response; `CardBuilderSearch` additive response fields (`matchKind`, `didYouMean`), `offset` query, and Cards-only cleanup; route query schema update. Slices: **Slice 1** (Cards-only mode rejection and dependency removal), **Slice 2** (near-match response fields), **Slice 3** (limit/offset paging), **Slice 4** (`/api/card-names`). Verification: route tests for each envelope/query path, db service tests, E2E mocks updated for `/api/card-names`.
  - Data/logic: normalization + fuzzy near-match helpers and `didYouMean` ranking in `packages/logic/src/deck-builder/` (Slice 2); deduped sorted name-index/suggestion helpers in `packages/logic/src/deck-builder/` (Slice 4). Reason: shared pure matching rules between server search and client suggestion list, keeping `packages/logic` side-effect free. Verification: unit tests named in slices; no schema migration or backfill. Analytics events live in web slices (Slice 5) with a small payload-shaping helper if tests need it; no new analytics system.

## Slices

### Slice 1: Remove Function mode and make builder search Cards-only

- **Value:** The builder shows one literal search path with a clear Card Search link, while the deterministic Function filter still narrows results and the builder no longer carries an LLM dependency.
- **Scope:**
  - `BuilderSearchPanel.tsx`: remove mode state/toggle, materialized Function state, parsed facet chips/callout, Clear search, `parseFacetParams`/`TEXT_PREFIX`/`facetChips` usage, and Function copy; keep explicit submit, loading/empty/error/disabled states, filters dialog trigger, and result list. Add new-tab Card Search link `Looking for what a card does? Try Card Search` to `/toolbelt/card-search`.
  - `BuilderFilterDialog.tsx`: remove `textFacets`/`onClearSearch` props, `FACET_KEYS`/`isFacetAsserted` lock logic, lock callout, `mergedSet`; keep all filter controls including deterministic `functions` chips and rarity/regulation fields.
  - `packages/logic/src/deck-builder/types.ts`/`index.ts`: remove `CardBuilderMode` and define `CardBuilderQuery` as a builder-specific query with only ruleset/text/facets/limit (+ offset in Slice 3); Function-only fields stay on `CardFunctionQuery` for Card Search. Keep the shared `CardFunctionSearchResponse` for Card Search; Slice 2 adds `CardBuilderSearchResponse` for the builder.
  - `packages/db/src/queries/card-builder-search.ts`: remove `functionSearch` dep/branch and Function-specific errors from `makeCardBuilderSearch`; `CardBuilderSearchLive` provides `StandardCardPoolLive` and `CardFunctionQueriesLayer` only; keep Cards entries cache and matched entries/function facet logic.
  - `apps/web/app/routes/api.card-search.ts`: query schema drops function branch; accept absent/`cards` mode, reject `function`/other as invalid envelope; return Cards-only envelope; remove unused Function state parsing.
  - Update builder/API/db tests and E2E mocks for single mode; delete Function-only tests and add tests for rejected `mode=function`, no `CardFunctionSearch` dependency, Card Search link target/rel, and preserved Function filter behavior.
- **Behavior and failure paths:** search still submits only explicitly, aborts superseded requests, ignores disabled envelope (paste fallback), shows inline retry on unavailable, and applies deterministic Function facet selections. A `mode=function` request never reaches a parser/embedding call.
- **Acceptance criteria:** builder has no mode toggle/materialized state/parsed badges/clear search; Card Search link opens a new tab; deterministic Function filter still filters results; `/api/card-search?mode=function` returns invalid envelope with tests; `/toolbelt/card-search` tests remain green and its code behavior unchanged; `CardBuilderSearchLive` has no `CardFunctionSearchLive` requirement.
- **Verification:** `pnpm --filter @pokedojo/db test` (CardBuilderSearch cards-only, zero function search calls), `pnpm --filter web test` (`builder-components.test.tsx`, `api-card-search-route.test.ts`, `workshop-deck-route-component.test.tsx`), `pnpm --filter web test:e2e` Workshop project (all card-search mocks updated for the Cards-only envelope), plus root `pnpm lint`, `pnpm typecheck`, and `pnpm test`.
- **Docs updates:** new plan/spec records the line 149 reversal when write-spec authoring occurs; no code docs in this slice.
- **Depends on:** none.
- **Rollback or stop:** revert slice; `/toolbelt/card-search` and `CardFunctionSearch` remain regardless.

### Slice 2: Typo-tolerant literal matching and did-you-mean fallback

- **Value:** Common misspellings, missing accents, and punctuation differences find the intended card or offer clear near matches instead of an empty dead end.
- **Scope:**
  - `packages/logic/src/deck-builder/`: add shared normalization (NFKD diacritic fold, lowercase, punctuation/apostrophe/whitespace normalization) and update literal strict matching/exact boost to normalize; add near-match token scoring with thresholds (short exact, 4-5 distance 1, 6+ distance 2), ranking by total distance then printing comparators, and top-3 unique `didYouMean` names. Export helpers/types from deck-builder barrel and package index.
  - `packages/logic/src/deck-builder/types.ts`: define builder-specific `CardBuilderSearchResponse extends CardFunctionSearchResponse` with required `matchKind` and `didYouMean`; leave the shared `CardFunctionSearchResponse` type unchanged. `packages/logic/src/deck-builder/index.ts` exports it.
  - `packages/db/src/queries/card-builder-search.ts`: return `CardBuilderSearchResponse`; select strict matches first; if strict count is zero, select near matches under the same clicked facets; set `matchKind` (`literal`|`near`) and `didYouMean`; keep `totalMatching` for chosen tier; no parser/embed/Vertex calls.
  - `apps/web/app/routes/api.card-search.ts`: pass through `matchKind`/`didYouMean` in the cards success envelope; update the builder client response guard to validate them; invalid/unavailable/disabled unchanged.
  - `BuilderSearchPanel.tsx`: render near-match `Callout` hint ("No exact matches for ...") and did-you-mean name buttons that set the query to the suggested name and submit a new search; show near result rows normally; keep strict results free of near matches.
  - Tests: logic normalization/fuzzy thresholds/ranking/strict precedence; db near fallback under facets and no functionSearch call; API route fields; builder client guard rejects malformed match fields; component near state, strict-first behavior, suggestion button resubmits exact name; Workshop Playwright mocks updated for the new response fields in all mocked builder searches, and E2E run.
- **Behavior and failure paths:** strict matches always win; fuzzy runs only when strict yields zero after facets; typos in set code/number do not trigger name-only fuzzy rows for unrelated cards; empty query still matches all strict; error/disabled states unchanged.
- **Acceptance criteria:** `ultrra ball` finds Ultra Ball rows and `profesor research` finds Professor's Research rows (or test fixtures proving the same); accent/punctuation query matches strictly; `matchKind` is `literal` when strict results exist and `near` only on fallback; did-you-mean buttons rerun exact search; zero LLM calls; component logic tests pass.
- **Verification:** `pnpm --filter @pokedojo/logic test` (literal-search/fuzzy tests), `pnpm --filter @pokedojo/db test` (card-builder-search tests), `pnpm --filter web test` (route + builder components), `pnpm --filter web test:e2e` Workshop project (updated response mocks), plus root `pnpm lint`, `pnpm typecheck`, and `pnpm test`.
- **Docs updates:** new spec records matching thresholds and response additions; no glossary/ADR.
- **Depends on:** Slice 1.
- **Rollback or stop:** remove near fallback and response fields; strict literal search remains.

### Slice 3: Default to 10 results with Show more paging over printing rows

- **Value:** Quick lookups show about 10 printing rows at a time with a clear shown/total count, and broad searches can page to more without dumping 25+ rows by default.
- **Scope:**
  - `CardBuilderQuery`: add optional `offset?: number`; keep `limit`. `CardBuilderSearch`: slice sorted matches by offset/limit, `totalMatching` remains full tier count. Update `api.card-search.ts` query schema `limit` default 10, `offset` optional int >= 0 default 0, slice response; keep max limit 100.
  - `BuilderSearchPanel.tsx`: request `limit=10` and offset 0 on submit; capture the submitted snapshot (`q`, clicked facets, response match fields) used by Show more and Retry; `ResultCount` uses accumulated shown / total; render `Show more` when shown < total. Show more requests next offset from the captured submitted snapshot (not live input or unsubmitted filter dialog state), appends next rows, guards request id/abort, shows Button `isLoading` while pending, and keeps existing rows with inline Retry on page error. Hide when all shown; reset submitted snapshot, results, and offset on new submit and suggestion click.
  - `BuilderResultList` stays printing-level; no name rollup. Tests: db offset/limit slicing and totals; route default limit/offset and invalid offset; component default request limit=10, Show more URL offset, appended rows, hidden at end, reset on new query, page error retry, and editing the input or applying filters without submitting before Show more still pages the submitted snapshot, then a new submit resets page and applies the new query/facets; Workshop Playwright mocks updated for the new `limit=10`/`offset` request and a multi-page response scenario asserting Show more.
- **Behavior and failure paths:** offset resets on every new submit/suggestion; input edits and filter Apply only stage the next submit and never change the snapshot Show more/Retry use; superseded page ignored; empty/disabled/error states unchanged; no duplicate printing rows on append; `ResultCount` remains a polite status.
- **Acceptance criteria:** default client and server limit is 10; result count shows shown/total; Show more appends next 10 and resets on new query; default 10-row payload is smaller than the 25-row baseline with the comparison recorded (discovery baseline: 10,480 bytes vs 27,552 bytes; 100 rows was 106,104 bytes); printing rows and add behavior unchanged; tests pass.
- **Verification:** `pnpm --filter @pokedojo/db test`, `pnpm --filter web test` (route + components), `pnpm --filter web test:e2e` Workshop project (updated paging mocks), plus root `pnpm lint`, `pnpm typecheck`, and `pnpm test`. Mandatory payload check: measure a populated response at `limit=10` versus `limit=25` through the route test fixture or local dev API (using the same result set) and record the byte comparison against the 10,480 / 27,552 baseline in the slice/spec evidence; do not mark the slice done without it.
- **Docs updates:** new spec records paging contract and default 10; no glossary/ADR.
- **Depends on:** Slice 1 (and Slice 2 response fields if ordering slices together).
- **Rollback or stop:** revert paging/default limit; builder returns to prior fixed limit with literal search intact.

### Slice 4: Instant name autocomplete with Combobox primitive and compact name index

- **Value:** Typing a card name shows instant keyboard-navigable name suggestions; picking one fills the name and immediately shows printing variants to choose from, without per-keystroke server traffic.
- **Scope:**
  - `packages/ui`: add `Combobox` component built on `react-aria-components` (controlled input/listbox, `aria-activedescendant`, arrow/Enter/Escape/click keyboard behavior, custom/free text, disabled/loading/empty states, tokens), export from index, Storybook story, tests in `packages/ui/src/__tests__/`. Update `docs/agents/ui-guidelines.md` primitive inventory if appropriate.
  - `packages/logic/src/deck-builder/`: add compact name index/suggestion helpers: `buildCardNameIndex` (deduped sorted display names) and `suggestCardNames(names, query, limit)` (min 2 normalized characters, normalized prefix-first then alphabetical substring, cap 8); share normalization helper with Slice 2; tests for accents/punctuation, min length, cap, ordering, dedupe.
  - `packages/db`: no new persistence; `/api/card-names` route (or a small db query helper if needed) reads `StandardCardPool.get({ includeBasicEnergy: true, ruleset: "standard" })` and maps unique names via logic helper.
  - New `apps/web/app/routes/api.card-names.ts`: flag check with `isEnabled`, disabled envelope on flag off, `{ ok: true, names: [...] }` with `Cache-Control: no-store`, service error envelope mapped to unavailable/invalid consistent with `/api/card-search`; route tests.
  - Client index loader (`apps/web/app/features/workshop/builder/` helper): module-level promise cache, fetch once on builder mount when flag/search enabled, clear cache on failure, handle disabled/error gracefully with no suggestions; no per-keystroke requests.
  - `BuilderSearchPanel.tsx`: replace `Input` with `Combobox` for query, supply filtered name suggestions, load index on mount, selecting a suggestion fills exact name and immediately submits search (offset 0, limit 10), preserve explicit submit and Enter behavior; component tests for keyboard navigation, typing with no per-keystroke fetch, selection triggers search, index failure keeps search working, min 2/cap 8.
  - Update `workshop.spec.ts` and any test fixture names: add a dedicated `**/api/card-names**` route mock returning deterministic compact names wherever the builder is rendered, alongside the existing `**/api/card-search**` mocks (distinct URLs, no interception overlap).
- **Behavior and failure paths:** suggestions only when 2+ chars and index loaded; no-results suggestion state is visually quiet; index fetch failure or disabled flag does not block typing or explicit search; stale/invalid index responses are ignored safely; selecting suggestion doesn't add a card directly.
- **Acceptance criteria:** new `Combobox` has Storybook story and tests covering keyboard/disabled/loading/empty; builder shows capped name-only suggestions from the compact deduped Standard name list (including basic Energy names); selecting fills name and runs search showing printing variants; one index fetch per session, zero per-keystroke requests; index route flag/error envelopes tested; E2E passes with mocked name route.
- **Verification:** `pnpm --filter @pokedojo/ui test` (Combobox tests), `pnpm --filter @pokedojo/ui build-storybook` (Storybook story builds), `pnpm --filter @pokedojo/logic test` (name suggestion helpers), `pnpm --filter web test` (new route test, builder components, deck route harness), `pnpm --filter web test:e2e` Workshop project (with `**/api/card-names**` and card-search mocks), plus root `pnpm lint`, `pnpm typecheck`, and `pnpm test`; measure `/api/card-names` payload size in a route test fixture (names only, compact).
- **Docs updates:** new spec records the name-only client index reversal of plan line 128 and the 2026-09-18 deferral; update `docs/INDEX.md` feature row after implementation if needed; primitive inventory note if changed.
- **Depends on:** Slice 1 (simplified panel), Slice 2 (shared normalization helper), Slice 3 (paged search submission).
- **Rollback or stop:** disable suggestion wiring and remove route/primitive use; explicit search remains. Never keep a hand-rolled suggestion list if the primitive is rejected.

### Slice 5: Builder search analytics

- **Value:** We can measure search volume, empty/error outcomes, result buckets, latency buckets, near-match share, and add conversion without storing sensitive text.
- **Scope:**
  - `BuilderSearchPanel.tsx`: record attempt start time at launch, emit `builder-search` once per unique user-initiated search attempt when its latest request settles: explicit submit, suggestion selection (launches a search), and initial-search Retry each emit once for their own attempt; ignore aborted/superseded attempts, Show more, and Show-more page-retry. Derive result/duration buckets and match kind from that attempt's envelope; keep payload keys limited to outcome, resultBucket, durationBucket, match.
  - Deck route add handler (`toolbelt.workshop.$deckId._index.tsx`): emit `builder-card-add` with outcome (`added`, `incremented`, `copy-limit`, `unaddable`) after `addPrinting`; no card name/ref/query text.
  - Tests: component tests stub `window.umami.track`, assert payload keys/values for each outcome, assert no raw query/card name appears, assert superseded/aborted attempt does not emit, suggestion selection emits once, initial-search Retry emits once on retry settle, and Show more / Show-more retry do not emit; route/component test for add event outcome. Keep helper pure/testable if bucket logic lives in a small module.
- **Behavior and failure paths:** SSR safe via existing `track` no-op; missing `window.umami` no-op; analytics never changes search/add behavior; no events for Show more or aborted requests; recovery Retry after an initial failure emits for the retry attempt while the failed attempt keeps its own single error event.
- **Acceptance criteria:** both events emitted with bucketed non-sensitive payloads and tests; no query text or card names anywhere in payloads; all existing search behavior unchanged.
- **Verification:** `pnpm --filter web test` (builder components, route component, analytics payload/emission tests under vitest), `pnpm --filter web test:e2e` Workshop project (final code state with all mocks), plus root `pnpm lint`, `pnpm typecheck`, and `pnpm test`.
- **Docs updates:** new spec records event names/payloads and privacy note; no privacy page change unless payload expands beyond current notice.
- **Depends on:** Slices 1-4 (final behavior and payload inputs).
- **Rollback or stop:** remove event calls or helper; no data migration required.

## Risks and stop points

- **Fuzzy matching false positives or missed examples:** stop if `ultrra ball` or `profesor research` does not reach the intended card through near fallback, if near matches appear alongside strict matches, or if near matching ignores active facets. Thresholds and ranking must be covered by pure tests before UI wiring.
- **Strict normalization changes existing matches:** stop if punctuation/diacritic normalization breaks existing literal query expectations (set code, collector number, search tokens) or changes exact-first ordering. Keep existing tests and add regression cases.
- **Paging state races:** stop if Show more duplicates rows, loses rows, appends a stale response, fails to reset on a new submit/suggestion, or reports wrong shown/total. Preserve request id/abort guards and test page reset and retry. Stop if the mandatory payload comparison (default 10 rows versus 25-row baseline) is missing or does not show a smaller response.
- **Analytics double-count or omissions:** stop if suggestion selection or initial-search Retry emits zero events or more than one per settled attempt, if aborted/superseded or Show more attempts emit, or if any raw query/card name enters a payload. Lock the rule with component tests stubbing `window.umami.track`.
- **LLM dependency removal regression:** stop if `/api/card-search` or `CardBuilderSearchLive` still requires `CardFunctionSearch`, if `mode=function` reaches a parser/embedding, or if `/toolbelt/card-search` behavior/tests change. Deterministic Function facet results must stay identical.
- **Shared response type leakage:** stop if `CardBuilderSearchResponse` changes the shared `CardFunctionSearchResponse` type or requires `CardFunctionSearch` callers to carry `matchKind`/`didYouMean`; the builder gets its own response type and the Card Search path stays untouched.
- **Name index mismatch or bloat:** stop if `/api/card-names` includes non-Standard names, duplicates, basic Energy omissions, or non-name data; stop if index fetch happens per keystroke or per remount instead of once per session, or if index failure blocks explicit search. Keep payload compact and verify size.
- **Combobox accessibility or primitive shortcut:** stop if the builder ships a hand-rolled dropdown, if keyboard/ARIA behavior is missing, or if the new `Combobox` has no story/tests. Use semantic tokens only.
- **E2E mocks and route matching:** stop if `/api/card-names` has no dedicated `**/api/card-names**` mock in Workshop Playwright (emulated Firestore has no card catalog) or if any builder test hits the real name route. Update mocks deterministically; existing `**/api/card-search**` mocks cover only the search URL.
- **Analytics privacy:** stop if any raw query text, card name, card id, set code, or printing ref enters event payloads; stop if aborted/superseded requests emit duplicate events.
- **Docs divergence:** stop if a new spec fails to record the reversed plan decisions (line 128 client index, line 149 Function mode) or if dated accepted plan `docs/plans/2026-12-23-deck-builder.md` is rewritten instead of superseded in new docs.
- **Card facts:** stop if tests or manual QA make unverified card-text claims; card facts come from fixtures or `pnpm ops cards`.

## Open questions

None. The frontier is settled by the ticket selection and the 2026-12-25 grilling rounds.
