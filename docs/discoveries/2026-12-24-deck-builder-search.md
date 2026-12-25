---
title: Deck builder search: simplify Function mode, autocomplete, fuzzy matches, and result limits
status: active
date: 2026-12-24
---

# Deck builder search: simplify Function mode, autocomplete, fuzzy matches, and result limits

## Goal and constraints

Chris's prompt: "let's do discovery on the deckbuilder. I see a few possible improvements. Autocomplete. Limit the numbef searches. Fuzzy matches, and possibly more."

Assumed focus: make the Workshop deck builder's card search faster, more forgiving, and cheaper to run, now that the printing-aware builder shipped. Chris added on 2026-12-24 that roughly 10 results feels right for this use case; 25 feels like too many. Chris also proposed removing natural-language semantic search from the deck builder altogether and agreed to fold it into this discovery; the interpretation recorded here is removing the builder's Function mode while keeping the deterministic Function filter and the separate `/toolbelt/card-search` tool. Product category and user job: a free competitive Pokémon TCG prep site's in-workspace deck builder where a player finds cards by name, set code, collector number, or function and adds exact printings to a saved Standard deck.

Baseline and constraints:

- `origin/main` is `29947c49` (includes the printing-aware builder #582 and follow-ups #583, #584, #585, #586). Local `main` is `bc081347`, behind; repo reads below use `origin/main` or worktrees. Deck builder plan/spec: `docs/plans/2026-12-23-deck-builder.md`, `docs/specs/2026-12-23-deck-builder.md`. Issue #125 is closed; PRs #582 through #586 are merged. No open issue or PR covers builder search improvements.
- The builder is Standard-only. Non-Standard and open-ruleset decks keep paste editing (`docs/plans/2026-12-23-deck-builder.md:23-28`).
- Cards mode is meant to be literal and LLM-free; Function mode is the only path allowed to parse text and call an LLM on explicit submit (`docs/plans/2026-12-23-deck-builder.md:61-66,97-101`). The 2026-12-23 plan's Search modes decision includes both Cards and Function modes (`docs/plans/2026-12-23-deck-builder.md:149`). Candidate 1 below reverses that decision by removing Function mode from the builder while leaving `/toolbelt/card-search` as the semantic surface.
- Results are printing-level rows because paper lists need exact set code and collector number (`docs/plans/2026-12-23-deck-builder.md:144-145`).
- `/api/card-search` is a loader-only JSON route gated by the `card-search` flag, which defaults on (`apps/web/app/routes/api.card-search.ts:26-30`, `apps/web/app/lib/feature-flags.server.ts:5-11`).
- UI follows primitive-first composition: no hand-rolled controls, and `packages/ui` currently has `Input`, `Select`, `Field`, `Dialog`, `ToggleChipGroup`, etc. but no combobox/autocomplete primitive (`packages/ui/src/index.ts`).
- The workspace is anonymous-first: visitors without a session get an anonymous Firebase account and an httpOnly server session cookie (`apps/web/app/features/auth/useAuth.ts:59-108`, `apps/web/app/routes/auth.session.ts:8-16`), and the builder sits behind `WorkspaceGate` until the session is ready (`apps/web/app/features/workshop/WorkspaceGate.tsx`). A session-uid quota can therefore cover guests without requiring sign-in, with a pre-cookie first-load caveat (`apps/web/app/lib/workshop.server.ts:51-76`).

## Signals observed

- **Explicit submit only, no autocomplete.** `BuilderSearchPanel` sends a request only from `submit()` on form submit or search button click; `changeQuery()` only updates local state (`apps/web/app/features/workshop/builder/BuilderSearchPanel.tsx:131-155,209-236`). The input is a plain `Input` with `placeholder` examples; there is no suggestion list, keyboard navigation, or type-ahead. A component test asserts "submits only on explicit submit" (`apps/web/app/features/workshop/builder/builder-components.test.tsx:388-400`; abort/supersede coverage at lines 418, 500, 525).
- **Fixed 25-row result cap, likely too high for quick lookup.** The panel always sends `limit=25` (`apps/web/app/features/workshop/builder/BuilderSearchPanel.tsx:140`), shows `ResultCount shown total`, and renders every returned printing row with no "show more" or page control (`apps/web/app/features/workshop/builder/BuilderSearchPanel.tsx:303-315`, `BuilderResultList.tsx`). The route accepts `limit` 1..100 (`apps/web/app/routes/api.card-search.ts:11-20`); the server slices to limit and returns `totalMatching` (`packages/db/src/queries/card-builder-search.ts:105-145`). Chris's 2026-12-24 feedback: "likely need like 10 results only 25 feels like a lot for this use case." Live checks that day: a 10-row response was 10,480 bytes versus 27,552 bytes for 25 rows and 106,104 bytes for 100 rows.
- **Strict literal matching.** `matchesLiteralCardQuery` lowercases and splits on whitespace; every token must be a substring of name or set name, an exact set code, an exact collector number, or an exact `searchTokens` entry (`packages/logic/src/deck-builder/literal-search.ts:74-90`). `isExactLiteralMatch` compares lowercase name or exact code/number (`literal-search.ts:62-72`). There is no typo tolerance, edit distance, punctuation, or diacritic folding. Tests cover positive matches and exactness only (`packages/logic/src/deck-builder/literal-search.test.ts:36-66`).
- **Live endpoint checks on 2026-12-24** (unauthenticated, read-only Cards-mode GETs to `https://pokedojo.pro/api/card-search`):
  - `?mode=cards&q=ultra&limit=25` returned 200, 4,123 bytes, 4 matches. First call took 5.27s (cold); three warm calls took 0.188s, 0.133s, 0.137s.
  - `?mode=cards&limit=25` (empty query) returned 200, 27,552 bytes, `totalMatching: 3546`, 25 shown. `limit=10` returned 10,480 bytes (0.158s warm); `limit=100` returned 106,104 bytes.
  - Typo queries `q=ultrra%20ball` and `q=profesor%20research` returned `totalMatching: 0`, zero results. A browser-side typo does not find `Ultra Ball` or `Professor's Research`.
- **Public, unthrottled endpoint with an LLM path.** `/api/card-search` checks only the feature flag; it has no auth check, rate limit, or request quota (`apps/web/app/routes/api.card-search.ts:25-86`). Function mode delegates to `CardFunctionSearch` (`packages/db/src/queries/card-builder-search.ts:92-98`), which calls the parser (Gemini) on non-materialized text and `VertexAiService.embedText` for dense retrieval (`packages/db/src/queries/card-function-search-live.ts:186-233`). The only cost control is per-process in-memory caches for parser and embedding results capped at 1,000 entries (`card-function-search-live.ts:152-183`). There is no cross-instance cap. The repo already has a rate-limit precedent for tracker sync: `consumeRate` with a 120/hour window and 429 `Retry-After` responses (`apps/web/app/features/tracker-sync/receive-battle-log.ts:118`, `receive-response.ts:13-20`). Removing Function mode from the builder (candidate 1) removes this LLM path from `/api/card-search`, but `/toolbelt/card-search` still calls `CardFunctionSearch` on its loader and has no rate limit (`apps/web/app/routes/toolbelt.card-search.tsx:55-90`).
- **Client-side index was deferred, then deliberately declined.** `docs/specs/2026-09-18-card-search-v2.md:27-31` says a client-side index / type-ahead was measured at 59 KB Standard / 410 KB all, gzipped, "viable, but deferred until a deck-builder use case needs it". The 2026-12-23 plan revisited the choice and deliberately kept server search to preserve one search logic owner (`docs/plans/2026-12-23-deck-builder.md:128`); the builder spec kept that server path. Candidate 4 would reverse that recorded decision and needs explicit approval.
- **No builder search analytics.** `track(event, data)` exists (`apps/web/app/lib/analytics.ts:11-16`) and is used for sign-in, battle-log upload, deck create/export, and share. `git grep -n "track(" origin/main -- apps/web/app/features/workshop/builder` returns 0 matches. There is no measurement of search volume, zero-result rate, mode split, latency, or add conversion.
- **UI primitive gap.** No `Combobox`, `CommandPalette`, `Autocomplete`, or `datalist` component exists in `packages/ui` or `apps/web/app` (`git grep` returned 0 matches). Any autocomplete UI needs a new shared primitive first under the UI guidelines.
- **Existing request hygiene.** The panel aborts stale requests with `AbortController`, tracks request IDs to ignore superseded responses, and disables inputs/buttons while `isSearching` (`BuilderSearchPanel.tsx:56-92`; tests at `builder-components.test.tsx:418,500,525`). Empty queries are allowed today and scan the whole Standard pool (3,546 matches live).
- **Function mode is a large, LLM-backed surface in the builder.** `BuilderSearchPanel` owns a mode toggle, materialized Function query state, parsed facet badges, lock callout, and Clear search (`BuilderSearchPanel.tsx:33-50,104-129,170-186,190-217,248-280`). `BuilderFilterDialog` locks controls for text-asserted facets and renders its own Clear search callout (`BuilderFilterDialog.tsx:64-66,163-168,326-333`). `/api/card-search` has a separate `mode=function` query branch (`api.card-search.ts:58-77`), and `CardBuilderSearch` takes a `functionSearch` dependency and delegates Function requests to `CardFunctionSearch` with `unique: "prints"` and `includeBasicEnergy: true` (`card-builder-search.ts:48-53,92-98`). That is the only builder path to the Gemini parser and Vertex embeddings (`card-function-search-live.ts:186-233`); Cards mode makes zero parser or embedding calls. The deterministic Function filter uses the 24 preclassified verbs (`packages/types/src/card-function.ts:15-40`; `facet-chips.ts:65`; `BuilderFilterDialog.tsx:326-333`) and stays even if the natural-language mode goes.
- **Standard pool size and prior data signal.** Prior discovery recorded 3,244 legal cards in the Standard pool on 2026-12-23 (`docs/discoveries/2026-12-23-next-product-and-reliability.md:28`); the live builder pool with basic Energy returned 3,546 matches for an empty query on 2026-12-24.

## Pattern matching

Comparables audited on 2026-12-24 from public pages only (no logins, no form submissions; dynamic widgets were not operated, so behavior claims come from page text and help copy):

### Limitless TCG Deck Builder

- URLs: https://my.limitlesstcg.com/builder and https://www.limitlesstcg.com/cards/syntax (accessed 2026-12-24)
- Observed: builder panel has Card Search / Favorites / Notes, a search field, "Search Filter", "Advanced Search", "no active filters", "0 cards found", and "Deck Search". Syntax page documents advanced queries (`type:`, `text:`, `set:`, `number:`, `regulation:`, `unique:cards`, price/sort options) and the `/` shortcut to focus the search bar.
- Table stakes / what works: explicit search with a power-user syntax, a keyboard shortcut to focus search, and a `unique:cards` rollup so repeated printings do not flood results.
- Gaps here: PokeDojo has a simpler literal search (name/set/number/searchTokens), no syntax, no `/` focus shortcut, no rollup or paging, and no suggestions while typing.
- Do not copy: the full field/operator/price language or ad-heavy mega-nav; it is a large parser surface and was an explicit non-goal in the builder spec.
- Differentiation: PokeDojo has a separate natural-language Function mode and curated learning content, so literal Cards mode can stay simple.

### PokemonCard.io Deck Builder

- URLs: https://pokemoncard.io/deckbuilder, https://pokemoncard.io/help, https://pokemoncard.io/card-database (accessed 2026-12-24)
- Observed: search input ("Search Pokémon Card Database…"), Filters, advanced `field:value` syntax with a `?` syntax guide, result count and Previous/Next pagination, format/sort controls, and a site-wide search overlay with "No results found", "Searching", and "↑↓ navigate · Enter open · Esc close". Help also documents `@` mention autocomplete from two characters and card tooltip autocompleters.
- What works: keyboard-navigable suggestion overlay and visible next/previous pagination; help is reachable from the search input. A public forum thread (https://pokemoncard.io/forums/general/new-deck-builder-may-2026, accessed 2026-12-24) shows users get confused when the default search scope changes between card name and card text, so clear labels matter.
- Gaps here: builder has no type-ahead, no syntax help, no pagination past the first 25 rows, and no keyboard navigation of results. Cards mode is literal while Function mode is semantic; that split needs to stay explicit so "search does not find card text" confusion does not repeat.
- Do not copy: silently changing what a default search matches, or hiding power syntax behind a help modal as the primary path.
- Differentiation: PokeDojo can offer forgiving literal search without requiring a syntax language.

### RK9 Labs Deck List Creator

- URLs: https://player.rk9labs.com/decklist/ and https://rk9labs.com/help/naic (accessed 2026-12-24)
- Observed: "Start by typing a card name in the search box. Tap a card image to add it, and tap again to add more... If you go over 4 copies it resets to 1" plus language selection, PTCG import, live totals, and a prominent exact set/number warning.
- What works: tap-to-add-multiples on results and an always-visible exact-printing warning for paper lists.
- Gaps here: PokeDojo's results only have a one-copy Add button; adding copies requires moving to the decklist +/- controls. No language support (likely out of scope for now).
- Do not copy: an ad-hoc mobile tap-only model or language matrix for a Standard-only tool.
- Differentiation: PokeDojo's decklist stays beside the results on desktop and keeps exact set/number rows.

### Scryfall API (adjacent, best-in-class card name matching)

- URLs: https://scryfall.com/docs/api/cards/autocomplete and https://scryfall.com/docs/api/cards/named (accessed 2026-12-24)
- Observed: `/cards/autocomplete` returns up to 20 names for assistive UI, ignores spaces/punctuation/capitalization, returns 0 items when `q` is under 2 characters, and orders nearest match first. `/cards/named?fuzzy=` allows misspellings and partial words (`jac bele` matches `Jace Beleren`). Search endpoints document a public 2 requests/second rate limit (500ms), max query length 1000, and pagination of 175 cards.
- What works: autocomplete is a deliberately small contract (minimum length, capped suggestions, prefix/nearest ordering) and fuzzy name resolution is separate from full-text search; rate limits are documented and enforced.
- Gaps here: `/api/card-search` has no autocomplete contract, no minimum length, no fuzzy path, no 429/Retry-After, and returns full `CardFunctionResult` payloads (up to 25 rows per request here vs 20 names there).
- Do not copy: Magic's 175-row page size, 1000-character queries, or price/art syntax.
- Differentiation: PokeDojo's suggestions can come from the curated Standard pool and set catalog and stay printing-aware.

Synthesis: table stakes for this category are fast/forgiving name discovery, clear exact-printing add controls, a path to results beyond one screen, and explicit cost/usage limits. None of the audited deck builders offers natural-language LLM search inside the editor; Limitless and PokemonCard.io rely on literal or syntax search plus filters, and RK9 relies on name search and taps. That suggests PokeDojo's semantic search belongs on its dedicated Card Search page rather than in the builder. PokeDojo's builder has exact printing add controls and empty/error/loading states, but lacks suggestions, typo tolerance, a roughly 10-row default window, paging past 25 rows, and usage measurement; the public Card Search page it would lean on also lacks a rate limit. The measured 59 KB gzipped Standard index makes local autocomplete a credible option instead of adding a search request per keystroke.

## Candidates

### 1. Remove natural-language Function mode from the builder

- **Outcome:** The builder has one search mode: literal Cards search by name, set code, set name, number, and filters. The Function mode toggle, materialized query state, parsed facet badges, locked filter controls, and Clear search escape hatch leave the builder. The deterministic Function filter stays, and a clear link points to `/toolbelt/card-search` for description search. `/api/card-search` becomes Cards-only with no LLM dependency; `/toolbelt/card-search` keeps semantic search.
- **Evidence:** The 2026-12-23 plan's Search modes decision includes both Cards and Function (`docs/plans/2026-12-23-deck-builder.md:149`), so this reverses a recorded human decision. Current builder Function surface: `BuilderSearchPanel.tsx:33-50,104-129,170-186,190-217,248-280`; `BuilderFilterDialog.tsx:64-66,163-168,326-333`; separate `mode=function` branch at `api.card-search.ts:58-77`; `CardBuilderSearch` function dependency and delegation at `card-builder-search.ts:48-53,92-98`; Gemini/Vertex path at `card-function-search-live.ts:186-233`. The preclassified 24-verb Function filter stays (`packages/types/src/card-function.ts:15-40`, `BuilderFilterDialog.tsx:326-333`), and `/toolbelt/card-search` still uses `CardFunctionSearch` (`toolbelt.card-search.tsx:55-90`). None of the 4 audited deck builders exposes LLM semantic search inside the editor.
- **Impact:** high. Simplifies the search panel, filter dialog, API branch, and tests; removes LLM latency, cost, and failure modes from the builder; makes autocomplete and fuzzy matching single-mode; avoids duplicating the dedicated Card Search tool.
- **Confidence:** high (uncalibrated) on the code surface and duplication; medium on the product tradeoff because there is no usage telemetry and new players may value in-context description search.
- **Effort:** small to medium. Remove the Function branch and state from the builder panel/dialog/route/service while keeping `CardFunctionSearch` for Card Search; update component tests, spec/plan docs, and add a link to Card Search. Hidden costs: reversing plan line 149 needs a recorded decision and spec cleanup, deleting Function-mode tests, deciding whether `/api/card-search` drops the `mode` parameter or rejects `mode=function`, and checking whether builder-only CardFunctionSearch options (`unique: "prints"`, `includeBasicEnergy: true`) have any other caller.
- **Risk:** medium. Loses in-context description-based discovery and adds one navigation hop to Card Search, which can trigger the dirty-draft prompt; the code change itself is low risk and freshly shipped.
- **Reversibility:** reversible in code because `CardFunctionSearch` and Card Search stay intact, though restoring the builder UI state and tests takes work.
- **Unknowns:** Should the Card Search link open in a new tab? Should the Function filter carry vocabulary hints that replace some of the natural-language ease? Does `/api/card-search` stay Cards-only long term? Is removal worth doing before any usage telemetry exists?
- **What would change the ranking:** Usage telemetry showing Function mode is a meaningful share of builder searches lowers it, and a strong onboarding requirement for in-builder description search also lowers it because that requirement strengthens the case for keeping Function mode. If it lands, candidate 4 becomes the main discovery aid alongside filters.

### 2. Add typo-tolerant literal matching and a "did you mean" fallback

- **Outcome:** In Cards mode, a small misspelling, punctuation difference, or missing accent (for example `profesor research` or `ultrra ball` in the live API) either finds the intended card or shows near-match suggestions instead of a dead-end "No matches". Strict matches always rank first, and Cards mode stays zero-LLM.
- **Evidence:** `packages/logic/src/deck-builder/literal-search.ts:62-90` uses lowercase substring/exact tokens only; live API checks on 2026-12-24 returned `totalMatching: 0` for `ultrra ball` and `profesor research`; `literal-search.test.ts` has no typo cases. Scryfall treats fuzzy name resolution as a separate, misspelling-tolerant path (`https://scryfall.com/docs/api/cards/named`, accessed 2026-12-24). PokemonCard.io forum feedback shows search-scope surprises are a real UX risk when matching behavior changes (`https://pokemoncard.io/forums/general/new-deck-builder-may-2026`, accessed 2026-12-24).
- **Impact:** medium-high. Typo dead ends are the most common quick-lookup failure and block adding a known card; good near-match suggestions also feed autocomplete later. More important if Function mode is removed and literal search is the only builder mode.
- **Confidence:** high (uncalibrated) that the gap exists; medium on the best scoring model.
- **Effort:** small. Pure helper in `@pokedojo/logic` (token normalization plus edit-distance or prefix scoring over the cached pool), tests, and either a server suggestion field or UI "Did you mean" chips. No LLM, no schema migration.
- **Risk:** low. False-positive fuzzy results can look like the search ignored the query; keep strict results separate from near matches and gate on a score threshold. Pool scanning is in memory.
- **Reversibility:** reversible. The strict matcher stays the default and the fallback can be removed or tuned.
- **Unknowns:** Should fuzzy matches auto-return as results or only as suggestions? What threshold? Should `searchTokens` (normalized ingest tokens) participate? Is diacritic folding needed for current Standard names? Do we rank by edit distance, prefix, popularity/play rate, or all?
- **What would change the ranking:** If autocomplete ships first and already surfaces near matches while typing, fuzzy fallback becomes a smaller follow-up. If analytics shows zero-result queries are rare, impact falls.

### 3. Trim the default result list to about 10, with a path to more only when needed

- **Outcome:** A search returns and renders about 10 printings by default instead of 25, matching this quick-lookup use case. The results header clearly states how many are shown out of the total, and if a broad query needs more, a "Show more" or paging control over printing rows reaches the rest without dumping 25+ rows by default.
- **Evidence:** `BuilderSearchPanel.tsx:140` hardcodes `limit=25`; `BuilderSearchPanel.tsx:303-315` renders a count and list with no paging; `BuilderResultList` renders one row per printing. Live calls on 2026-12-24: empty query had `totalMatching: 3546`; `limit=10` returned 10,480 bytes vs 27,552 bytes at 25 and 106,104 bytes at 100. Chris's 2026-12-24 feedback said about 10 results is likely right and 25 feels like a lot. Limitless documents `unique:cards` to collapse prints (`https://www.limitlesstcg.com/cards/syntax`, accessed 2026-12-24); PokemonCard.io shows Previous/Next pagination on its card database results; Scryfall documents `unique` modes and paging. The accepted plan mandates printing-level rows (`docs/plans/2026-12-23-deck-builder.md:144`) and rejected name-level results with a printing chooser (`docs/plans/2026-12-23-deck-builder.md:168`), so this candidate keeps printing rows and only trims/pages them.
- **Impact:** medium. Faster scanning and less scrolling per search, smaller default payload on mobile, and alignment with the stated expectation for this tool.
- **Confidence:** high (uncalibrated) that 25 is the current cap and that Chris prefers about 10.
- **Effort:** small for the default cap change (the `limit` value in `BuilderSearchPanel` plus tests; optionally align the server default from 50). Medium only if "Show more" paging over printing rows is included (API paging shape, UI state reset on query changes, loading/error states, and tests). Hidden costs of the bigger version: larger payloads on demand (106 KB at limit 100), mobile list rendering, and interaction with autocomplete/fuzzy ranking.
- **Risk:** low for the cap change; low-medium for paging. Changing the cap is a one-line behavior change with test updates; paging adds state that must reset on new query/filter changes.
- **Reversibility:** reversible.
- **Unknowns:** Is 10 a hard cap or a first-page size? If broad queries need more, is "Show more" paging over printing rows enough? Should the server default change from 50 to 10 too? Should autocomplete suggestions also cap at 10? How should the count read at 10 of 3,546? The accepted plan requires printing-level rows (`docs/plans/2026-12-23-deck-builder.md:144`) and explicitly rejected name-level results with a printing chooser (`docs/plans/2026-12-23-deck-builder.md:168`), so a rollup would be a separate reversal needing explicit approval.
- **What would change the ranking:** If 10 is the final cap and paging is not wanted, this becomes a tiny quick win. If "Show more" paging is expected now, effort rises and it drops below candidate 4. If autocomplete lands, broad result lists matter less.

### 4. Add instant autocomplete from a compact Standard card index

- **Outcome:** While typing, the player sees a keyboard-navigable suggestion list of matching card names, set codes, collector numbers, and set names from a preloaded compact Standard index. Suggestions appear without a server request per keystroke (debounced only if a server fallback is used, minimum 2 characters, capped suggestions); picking a suggestion fills the query or adds the exact printing, and explicit Submit still powers full search.
- **Evidence:** `BuilderSearchPanel.tsx:131-155,209-236` only searches on submit; no suggestion component exists. `packages/ui/src/index.ts` has no combobox/autocomplete primitive. `docs/specs/2026-09-18-card-search-v2.md:27-31` measured a client-side index at 59 KB gzipped for Standard (410 KB all) and deferred it until a builder caller needed it; the 2026-12-23 plan revisited that choice and deliberately kept server search to preserve one search logic owner (`docs/plans/2026-12-23-deck-builder.md:128`). This candidate is a deliberate reversal of that recorded decision, justified by live evidence: warm calls take 130-190ms, a cold call took 5.27s, and 25 rows returned 27.5 KB, so typing would trigger expensive requests if done naively. Limitless offers `/` focus and explicit advanced search; PokemonCard.io renders a keyboard-driven search overlay (`↑↓ navigate · Enter open · Esc close`); Scryfall's autocomplete caps at 20 names and returns nothing under 2 characters. If candidate 1 lands, the builder has one literal mode, so suggestions have one job and no Function materialized state to preserve.
- **Impact:** high. Removes most typing-to-find friction, reduces repeated server searches, and makes set codes discoverable without memorizing them.
- **Confidence:** high (uncalibrated) on the gap and feasibility evidence; medium on current index size and wiring cost.
- **Effort:** medium to large. Add a reusable `Combobox`/autocomplete primitive to `packages/ui` (trigger, listbox, option rows, keyboard nav, `aria-activedescendant`, empty/loading states), generate or serve a compact Standard index, wire it into `BuilderSearchPanel`, and add component/E2E tests. Hidden costs: an index build/publish path (so it stays current after set releases and basic Energy inclusion), cache/invalidation, bundle or payload budget, mobile layout, and updating the Playwright mocks at `apps/web/tests/e2e/workshop.spec.ts:227,350,439`. Candidate 1 reduces UI wiring but not the index plumbing.
- **Risk:** medium. Reverses the plan's one-search-logic-owner decision and needs explicit approval; new accessibility surface, stale-index drift from the Standard pool, bundle growth (59 KB gzipped is material on mobile), and risk of autocomplete conflicting with exact printing selection if suggestions are name-level only.
- **Reversibility:** reversible. The server search path stays intact; the index/suggestion layer can be removed or feature-flagged without changing saved decks.
- **Unknowns:** Where does the index come from (build artifact, loader payload, or public JSON route)? Do suggestions fill the query (name-level) or add a printing directly? Search results stay printing-level per plan. Does the index include basic Energy and regulation mark filtering? Does the builder preload it on Build tab or lazily on focus? Does a client index later serve Toolbelt Card Search too, or stay builder-only? Is the 59 KB measurement still accurate after the 2026-12-23 builder changes?
- **What would change the ranking:** If the index cannot be published or kept fresh cheaply, a lightweight `/api/card-search/suggest` endpoint with strong caching may be better. If quickest visible improvement is wanted, fuzzy fallback first is lower risk. If bundle budget is tight, lower it.

### 5. Instrument builder search events to learn what players actually search for

- **Outcome:** Umami events record search submissions with mode (while any mode exists), whether the query was empty (bucketed counts, not raw query text by default), result count bucket, reached-cap indicator, duration, outcome (success/error/disabled/rate-limited), and add-from-result. This gives evidence for ranking fuzzy, autocomplete, Function-mode removal, and result trimming.
- **Evidence:** `apps/web/app/lib/analytics.ts:11-16` exposes `track`; existing events cover auth, battle-log upload, deck create/export, and share, but `git grep -n "track(" origin/main -- apps/web/app/features/workshop/builder` returns 0. Prior discovery relied on issue/code evidence and explicitly noted no analytics data to rank pages (`docs/discoveries/2026-12-23-next-product-and-reliability.md:101`).
- **Impact:** low-medium. No immediate UI change, but de-risks the other four candidates and tells us whether search counts, typos, result caps, or Function usage are real problems.
- **Confidence:** high (uncalibrated).
- **Effort:** small. Add `track` calls at submit/response/add, plus a small test around payload shape. No server change.
- **Risk:** low. Avoid sending query text or card names that could be sensitive; keep to buckets and mode. Confirm Umami availability/consent behavior before shipping.
- **Reversibility:** reversible.
- **Unknowns:** Is collecting bucketed search metadata acceptable under the current privacy notice? Are aggregate counts enough, or is opt-in query text wanted? Should the duration be client fetch time?
- **What would change the ranking:** If immediate visible improvements are preferred, lower it. If the decision to remove Function mode or the fuzzy/autocomplete choice is contested, raise it and ship first.

## Ranking

1. **Remove natural-language Function mode from the builder (candidate 1):** removes the largest piece of search complexity, the only LLM path in the builder, and a duplicate of the dedicated Card Search tool. It also simplifies autocomplete and fuzzy work to a single literal mode. Medium product risk because it reverses a human decision and no usage data exists.
2. **Typo-tolerant literal matching and "did you mean" fallback (candidate 2):** smallest reversible fix with direct live evidence (`ultrra ball`, `profesor research` return 0), stays inside the pure zero-LLM path, and becomes more important once literal search is the only builder search.
3. **Trim the default result list to about 10 (candidate 3):** a tiny quick win that matches Chris's stated preference, cuts mobile scrolling and default payload from 27.5 KB to 10.5 KB, and can stay small if paging is deferred.
4. **Instant autocomplete from a compact Standard index (candidate 4):** highest remaining UX impact and the clearest lever to cut server searches, backed by the measured 59 KB gzipped index. Larger effort because it needs a new `packages/ui` combobox and an index publish path, and it also reverses a recorded plan decision (plan line 128).
5. **Instrument builder search events (candidate 5):** small, high-confidence, and useful for deciding the others, but indirect user value. With Chris leaning toward one ticket for most findings, this can ride along or be deferred.

Evidence that would reorder: usage telemetry showing Function mode is a meaningful share of builder searches drops candidate 1, and an onboarding requirement for in-builder description search also drops it (it strengthens the case for keeping Function mode); analytics showing zero-result queries are rare drops candidate 2; if "Show more" is required now, candidate 3 rises in effort and falls below candidate 4; confirming a maintainable generated Standard index keeps candidate 4 fourth or raises it, while a tight bundle budget lowers it; if a public Card Search rate-limit ticket is folded in, that is separate scope and should not silently join the builder ticket.

## Duplicates and already-solved work

- Issue #125 is closed and PRs #582 through #586 are merged; no open issue or PR covers builder search improvements. Prior discoveries (`docs/discoveries/2026-12-21-next-quality-pass.md`, `2026-12-23-next-product-and-reliability.md`) did not select builder search work.
- `docs/specs/2026-09-18-card-search-v2.md:27-31` deferred a client-side index until a deck-builder caller needed it; the 2026-12-23 plan revisited and deliberately declined it to preserve one search logic owner (`docs/plans/2026-12-23-deck-builder.md:128`). Candidate 4 is a deliberate reversal of that recorded decision, not a duplicate shipped feature.
- Function mode is shipped from a human decision (`docs/plans/2026-12-23-deck-builder.md:149`) in PR #582. Candidate 1 is a deliberate reversal of that decision, not a duplicate ticket. `CardFunctionSearch` and `/toolbelt/card-search` stay as the semantic surface.
- `CardFunctionSearch` already caches parser and embedding results per text (FIFO max 1,000) and the Standard pool is TTL-cached (`packages/db/src/queries/card-function-search-live.ts:152-183`, `packages/db/src/queries/standard-card-pool.ts`). Do not ticket "cache identical Function queries" as new; any future rate-limit ticket for `/toolbelt/card-search` is about request limits and cross-instance protection, not re-caching.
- The builder already aborts in-flight requests and ignores superseded responses (`BuilderSearchPanel.tsx:56-92`); no duplicate-request bug was observed. Client debounce/minimum length belongs with candidate 4 only if a network suggestion path is chosen.
- Analytics plumbing exists (`apps/web/app/lib/analytics.ts`), but no builder search events exist; candidate 5 adds events, not a new analytics system.
- No combobox/autocomplete primitive exists in `packages/ui`; that is a required shared piece for candidate 4, not a duplicate.
- `/toolbelt/card-search` uses the same 25-row limit and explicit submit pattern (`apps/web/app/routes/toolbelt.card-search.tsx`); keep this discovery focused on the builder unless Chris wants shared behavior changed too, and keep semantic search on that page.

## Alternatives and non-goals

- **Full Limitless-style query syntax parser:** larger parser surface, price filters, and syntax help were explicit non-goals in the builder spec (`docs/plans/2026-12-23-deck-builder.md:30-37`). Avoid unless requested.
- **LLM autocomplete or LLM typo correction:** would put Gemini/Vertex on keystrokes or every literal query, conflicting with the zero-LLM Cards mode design and the cost concern for the remaining public semantic path.
- **Search-on-every-keystroke against the current endpoint:** rejected because warm requests already cost 130-190ms and a cold request took 5.27s, and it would multiply public traffic. Use a local index or an explicitly debounced, rate-limited suggestion endpoint instead.
- **Rate-limiting or gating `/toolbelt/card-search` as part of this work:** after candidate 1, `/api/card-search` is a cheap cached pool scan with no LLM path. The remaining public Gemini/Vertex endpoint is the Card Search page, which has no rate limit today (`apps/web/app/routes/toolbelt.card-search.tsx:55-90`). That deserves its own ticket, not a prerequisite for these five. If addressed, anonymous-first gives guests an anonymous Firebase account and server session cookie (`apps/web/app/features/auth/useAuth.ts:59-108`, `apps/web/app/routes/auth.session.ts:8-16`), so a session-uid quota can cover guests; pre-cookie first loads and session-exchange failures such as #496 need a fallback, and edge/Cloud Armor would need a Pulumi change.
- **Name-level result rollup with a printing chooser:** explicitly rejected in the builder plan (`docs/plans/2026-12-23-deck-builder.md:168`) after paper-list research; keep printing-level result rows unless a human deliberately reverses that decision.
- **Changing Cards mode to search card text (like PokemonCard.io's debate):** out of scope and would blur the literal search scope; keep Cards literal and leave description search to Card Search.
- **Price or ownership filters, non-Standard pools, language selection, bulk tap-to-add, deck template suggestions:** separate product work, not prerequisites for these five.

## Assumptions and open questions

Assumptions:

- Focus is the Workshop deck builder search experience and its operational cost, based on Chris's 2026-12-24 prompt. Impact: medium; validation: confirm at selection.
- Chris proposed removing natural-language semantic search from the builder and asked to fold it in; this is interpreted as removing the builder's Function mode while keeping the deterministic Function filter and `/toolbelt/card-search`. Impact: medium; validation: confirm scope at selection.
- Chris said he is likely to want most of the findings handled as one ticket; recorded as a preference, not a selection. Impact: low; validation: confirm ticket split at selection.
- `origin/main` at `29947c49` includes the current builder; local `main` at `bc081347` is behind, so implementation should start from a fresh worktree on `origin/main`. Impact: low; validation: fetch/rebase before coding.
- Live measurements reflect the deployment on 2026-12-24 and include cold-start variance; warm numbers are more representative of interactive use. Impact: low; validation: re-run timings after deploy if latency matters.
- Pattern matching used public pages and help/API docs only; dynamic search widgets were not operated and no login-gated views were audited. Impact: medium; validation: hands-on checks if candidate 1 or 4 needs parity detail.
- Issue scan ran with authenticated `gh` on 2026-12-24; open issues returned none for deck builder search. Impact: low.
- The 59 KB Standard index size comes from the 2026-09-18 spec measurement and may differ after later data changes. Impact: medium; validation: measure current pool if candidate 4 is selected.

Open questions:

- What did "limit the number of searches" mean: a server-side cap to control cost/abuse (now mainly relevant to `/toolbelt/card-search`), fewer search requests by using autocomplete/local matching (candidate 4), or fewer result rows/paging (candidate 3)?
- Confirm removal scope: builder Function mode only, keep the deterministic Function filter and a Card Search link? Should the link open in a new tab? What should `/api/card-search` do with the `mode=function` parameter?
- Should the builder return 10 results total, or 10 with "Show more" paging over printing rows? Should the server default also drop from 50 to 10? Name-level rollup was rejected in the plan and needs explicit approval if revisited.
- Should candidates 1 through 4, or all five, become one backlog ticket as Chris indicated he is likely to want? Or should any split out?
- For autocomplete, should the index be a local preloaded artifact or a lightweight suggestion endpoint? Should suggestions fill the query (name-level) or add a printing directly? Should it cover set codes/names and basic Energy?
- For fuzzy matching, should near matches appear as results, as "Did you mean" chips, or only in the empty state? Which ranking/score threshold?
- Should rate limiting `/toolbelt/card-search` be a separate ticket, and if so what limit/window is tolerable for shared IPs and guest players? Should it key on the anonymous session uid, IP, or both, and how should requests before the session cookie lands be handled? Is a Firestore-backed limiter, in-memory per-instance limiter, or edge/Cloud Armor acceptable? Does it need a Pulumi change?
- For analytics, is bucketed search metadata acceptable under the privacy notice, and should raw query text ever be collected?

## Selection

Selected by Chris on 2026-12-25: all five candidates as one backlog ticket.

- Issue [#587](https://github.com/cdierkens/pokedojo/issues/587): feat(web): streamline deck builder search (Main board: Ready, P1, L).
