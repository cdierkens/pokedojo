---
title: Printing-aware deck builder in Workshop
status: active
date: 2026-12-23
---

# Printing-aware deck builder in Workshop

## Ticket

Reopened issue [#125](https://github.com/cdierkens/pokedojo/issues/125): "feat(web): add Deck Builder to the Toolbelt" (P1, L, In progress on the Main project board).

Problem: building a deck in Workshop requires pasting a TCG Live export into a textarea. Card Search is a separate read-only tool, so players cannot discover cards by name, printing, or function and add them to a saved deck in one place. Paper tournament lists also need exact set codes and collector numbers, which a name-only add flow would lose.

Intended outcome: a Standard-only deck builder inside the Workshop deck detail page with printing-level search (Cards and Function modes), add/remove controls, advisory validation, paste import, and one explicit Save creating a new `DeckVersion`, alongside the existing Track tab for games and matchups.

Done criteria: the constraints and acceptance criteria on #125, plus the named verification in each slice below. Discovery: none (direct ticket from the 2026-12-23 brainstorming session).

## Scope and non-goals

In scope:

- Workshop deck detail gets **Build** and **Track** tabs under a persistent deck header. The selected tab is URL state (`?tab=build|track`, default Build) so returning from a game review lands on Track.
- Standard decks get a printing-aware builder in Build: fast literal search by name, set, and number, plus explicit Function search reusing the existing semantic/function path and its accepted text-authoritative facet rules.
- Printing-level results (image, name, set code, collector number, rarity, Add) and a decklist that shows exact printings.
- In-memory draft editing, one explicit Save creating one `DeckVersion` through the existing `saveDeck` flow, dirty-state guidance, and paste import through a toolbar dialog.
- Advisory validation and counts, not a save gate.
- Non-Standard and open-ruleset decks, and the `card-search` flag-off case, keep the existing paste editor in Build with a clear note.

Non-goals:

- No Expanded, GLC, Unlimited, or open-ruleset builder in this slice.
- No opening-hand shuffle, prize test, tabletop playtest, or scenario/Dojo integration in this slice.
- No Limitless-style advanced search syntax parser, price filters, or art-preference filters beyond the shared facets below.
- No public deck sharing, deck health audit, or tournament submission integration.
- No new page route or storage model. A loader-only JSON resource route for builder card search is the only new route.
- Do not change the existing `/toolbelt/card-search` page behavior; any shared model change may add optional fields but defaults to current behavior.

## Behavior and systems model

### Surface and navigation

- `/toolbelt/workshop/$deckId` keeps one persistent deck header showing deck name, ruleset/format, total card count, and save state (Saved / Unsaved changes / Saving…).
- Below the header, `Tabs` switches between **Build** and **Track**. `?tab=track` is canonical URL state; `?tab=build` or absent means Build. Game review's "Back to <deck>" link targets `/toolbelt/workshop/${deck.id}?tab=track`, and Track is the tab used to reach game review.
- Track contains today's matchups, games list, Add game, and delete-game controls unchanged. Build contains metadata, notes, archetype, builder/decklist, and Save.
- Non-Standard or open-ruleset decks show the existing paste editor in Build with a short note that card search is Standard-only for now. If the `card-search` flag is off, Standard decks also use the paste editor with a note that card search is unavailable. Changing a deck's ruleset to Standard reveals the builder.
- The deck detail loader calls `isEnabled("card-search", request)` and returns `cardSearchEnabled` so the initial render chooses the paste fallback without waiting for a failed search request. `/api/card-search` still checks the flag as a second guard and returns the disabled envelope.
- Ruleset-switch behavior for a dirty Standard draft: switching away from Standard keeps the unsaved draft by serializing it into the paste textarea (never silently reverts to the last saved list), and the draft remains dirty. Switching back to Standard re-parses the paste text into the builder draft when it is valid; if it has parser errors, the paste editor stays visible with its errors until fixed. A user who wants the last saved list uses Discard.

### Builder draft and save

- The draft is lifted state holding the structured `Decklist` plus editable metadata (`name`, `notes`, `archetype`, ruleset id/label, format) and the paste-mode text when in fallback. It seeds from the current `DeckVersion` and `Deck`.
- `DeckMetadataFields` gains an optional controlled API (`value` + `onChange` callbacks or equivalent) used by the builder; the existing Workshop index create form can keep its uncontrolled defaults. Metadata changes flow into the draft and dirty predicate.
- Dirty predicate compares the current draft (decklist, name, notes, archetype, ruleset, format, paste text if shown) with the seeded saved snapshot. It is the single source for the header state and navigation guards.
- Save payload follows the **visible editor**, not only ruleset/flag. In builder mode (Standard with card search enabled and the builder currently visible), Save sends `serializeDecklist(draft.decklist)` as `decklistText`. In paste mode (non-Standard, open ruleset, card-search flag off, or a Standard deck whose paste text is currently invalid after a ruleset round-trip), Save sends the paste textarea draft text itself as `decklistText`, so literal paste edits reach `saveDeck` and its parser remains the error authority; invalid paste text returns the existing `decklistText` field error while preserving the draft. Both modes send the draft metadata through the existing `save-deck` action. Save-and-continue from the unsaved dialog submits that same visible-editor draft payload, not DOM FormData. Tests cover save and save-and-continue from the Standard-invalid-paste state as well as non-Standard and flag-off paste states. The server's `saveDeck` remains the authority: an unchanged list updates metadata only; a changed list creates exactly one `DeckVersion`.
- On successful save, the baseline resets, the draft reseeds from the returned deck, and the existing "Deck saved" notification appears. On failure, inline field errors remain and the draft is preserved.
- Switching from Build to Track or navigating away with unsaved changes opens a three-action dialog: Save and continue, Discard and continue, Cancel. Browser unload/reload uses a `beforeunload` warning. Track's Add game always attaches to the current saved version; the prompt prevents advancing with an unsaved draft.

### Builder search

- The search panel has two modes in the Build tab: **Cards** (default) and **Function**. Cards mode performs literal matching against the builder's Standard pool (which includes basic Energy printings) with no parser or embedding call: card name tokens, live set code or set name, and collector number (for example `SSP 76` or `76`), plus shared filters.
- Function mode runs the existing `CardFunctionSearch` path only on explicit submit (button or Enter), with pending, empty, and error states. It follows the accepted text-authoritative facet rules in `docs/specs/2026-09-27-card-search-text-authoritative-facets.md`: where text and clicked filters name the same facet key, text wins; parsed query facets render as non-removable badges; filter controls for keys the text asserts are locked; **Clear search** drops the query and its parsed facets and keeps clicked filters. Clicked filters only add keys the text is silent about. Reuse `resolveFacets`, `shadowedKeys`, and the query-lock explanation rather than inventing a second precedence model.
- Shared filters include set, regulation mark, card type, trainer subtype, stage, rarity, and existing facets exposed by the builder filter panel (type, mechanic, ability, HP range, weakness, resistance, attack cost, retreat). Values within one facet OR and different facets AND. Both modes apply the same effective filters; a clicked filter shadowed by the query is retained but inactive, and changing a non-shadowed filter keeps the materialized query state (parsed facets/tilt/vector text) so changing a filter does not re-parse or widen the query.
- The builder filter model extends the shared pure `FacetSpec` with a regulation-mark facet (canonical lower-case values such as `h`, `i`, `j`, plus `none` for unmarked cards). `matchesFacets`/`FacetCardInput` gain `regulationMark`; `precedence.ts` (`FACET_KEYS`, `resolveFacets`, `shadowedKeys`, `facetValueText`) gains the key so text-wins shadowing and locked controls work; `facet-params.ts` and `facet-chips.ts` gain the codec/param and chip label (or a builder-local codec with the same precedence tests). Basic Energy printings follow the basic-Energy rule below and are not excluded by a regulation-mark selection because they are always legal in Standard. Set filtering uses the existing `setId` facet, with builder options mapped from `SET_CATALOG` entries (displaying live code + set name) so companion sets sharing a live code are distinguishable. This is an additive extension to the accepted search facet model; the write-spec stage updates the facet documentation and its non-goal note. The existing FilterDialog is not forced to show every new control; the builder gets its own filter panel composed from `ToggleChipGroup`, `RangeInput`, `Checkbox`, `Field`, and `Button`.
- Search results are printing rows: card image/face, name, live set code, collector number, rarity, and an Add button. Each row identifies one printing by `setCode` + `collectorNumber` and carries `addable` plus a reason when Add is disabled.
- Search states: idle guidance, searching spinner/skeleton, results with count, empty state naming the query/filters, and inline error with retry. No result action performs an LLM call on keystroke.
- Flag-off and service failures are normal JSON envelopes, not thrown route errors: `/api/card-search` checks the `card-search` flag with `isEnabled` and returns `{ ok: false, error: { code: "disabled" } }` instead of throwing; builder treats `disabled` as the paste-editor fallback. Query/service failures return `{ ok: false, error: { code: "unavailable" | "invalid", message } }` and show an inline `Callout` with retry; unexpected route exceptions remain boundary errors.

### Standard pool and basic Energy

- The shared pool loader takes an explicit `includeBasicEnergy` flag. Default Card Search behavior remains the existing `listStandard` legal pool without basic Energy; the builder opts in to `includeBasicEnergy: true` for both Cards and Function modes, adding basic Energy printings. This preserves `/toolbelt/card-search` results while letting the builder find all legal cards. Basic Energy cards in Firestore can have `regulationMark: null` (verified: MEE-1 and SVE-9 Grass Energy have null mark, `category: "Energy"`, `energyType: "Normal"`), while Deck Check treats basic Energy as always legal. A pool built only from `CardSearch.listStandard` would exclude them.
- Add a `CardSearch.listBasicEnergy` repository method (querying basic Energy docs by `energyType: "Normal"` and/or the shared name rule) and share one `isBasicEnergyName` helper in `@pokedojo/logic` covering both registry names ("Grass Energy") and TCG Live spellings ("Basic {G} Energy", "Basic Grass Energy"). Move Deck Check's `BASIC_ENERGY_NAMES` to this shared helper and consume it in both places.
- Extract the TTL-cached Standard pool loading (`listStandard` + legal names, plus `listBasicEnergy` when requested) from the closure inside `makeCardFunctionSearch` into a shared cached module/service in `@pokedojo/db` consumed by both `CardFunctionSearch` and the new builder search. Cache entries are keyed by `(ruleset, includeBasicEnergy)` and include a test seam/clock with tests for TTL expiry, cache reuse, and the default exclusion of basic Energy.
- Add additive `includeBasicEnergy?: boolean` to `CardFunctionQuery` (default `false`). Function mode's builder request sets it to `true`; normal `/toolbelt/card-search` queries leave it unset, so their pool/results are unchanged. Tests assert default Card Search results exclude basic Energy and builder mode includes them.
- Basic Energy printings are addable even when their regulation mark is null, bypass the regulation-mark facet filter, and are exempt from the 4-copy cap. Tests add a null-mark Grass Energy printing and exceed four copies.

### Add, remove, copy rules, and printing eligibility

- Adding a printing inserts an entry into the matching section (`Pokémon`, `Trainer`, `Energy`) or increments the existing entry for that printing. Two printings of the same name stay separate entries.
- Printing identity matching uses a canonical printing key (`setCode` normalized, numeric collector numbers compared without leading zeros, non-numeric ids verbatim), while existing saved entries keep their stored `CardReference` on seed and edit. A saved version containing a padded ref such as `SSP 058` seeds unchanged; adding `SSP 58` from search matches the same canonical printing key and increments that row instead of creating a duplicate or rewriting the stored ref. The dirty baseline is the unchanged serialized stored draft, matching `saveDeck`'s round-trip comparison, so an untouched seeded deck never creates a spurious version; a count change creates exactly one version and preserves the stored line's ref format. Tests cover padded saved refs, canonical add matching, unchanged baseline save, and changed-count save.
- Copy count is capped at 4 per card name across all printings. Adding beyond the cap is disabled with a clear label; basic Energy names are exempt and can exceed 4. Existing pasted/imported lists over the cap remain loadable and display a warning.
- Canonical collector number: numeric local ids are stored unpadded (`076` -> `76`, `009` -> `9`); non-numeric ids stay verbatim (`TG017`, `PR-SW`). `CardReference` derivation returns a result union with nullability handling, because `CardSearchResult.liveCode` and `localId` are nullable.
- A printing is **addable** only when it has a non-null live code and collector number and a single-entry serialize -> `parseDecklist` round trip succeeds with zero errors and the same ref/name. `parseDecklist` currently requires the collector number to contain a digit, so a no-digit id such as `PR-SW` is not round-trippable and must not be silently added. Such printings (and null-ref printings) may still render in results with Add disabled and an explicit reason ("missing set code", "missing collector number", "collector number not supported by decklist export"); the first slice does not widen the parser grammar. Tests cover padded numeric (`076` -> `76`), `TG017`, `PR-SW` disabled, and null liveCode/localId disabled.
- Deck rows show count controls (increment, decrement, remove at zero), name, live set code, collector number, and image/link preview. Decrementing to zero removes the row.

### Paste import

- "Paste TCG Live list" in the Build toolbar opens a `Dialog` with the existing `Textarea` and inline parser errors from `parseDecklist`.
- A valid paste replaces the draft decklist after confirmation if the draft is dirty; an invalid paste leaves the draft untouched and names the first error line. Paste never saves by itself.
- Copy list remains available from the decklist toolbar.

### Advisory validation

- The builder shows `X/60` total and per-section counts, copy-limit warnings (name over 4 excluding basic Energy), and a readiness state (`Ready` when total is 60 and copy rules pass; otherwise the missing conditions). Full card legality stays in Deck Check, linked from the validation summary.
- Validation never blocks saving an incomplete draft.

### Search result and ordering contract

- `CardFunctionQuery` gains additive `unique?: "names" | "prints"` (default `"names"`) and `includeBasicEnergy?: boolean` (default `false`). Default values preserve today's pool, `keepLatestPerName` behavior, `totalMatching` as distinct names before limit, and all `/toolbelt/card-search` responses. The builder's Function request sets both `unique: "prints"` and `includeBasicEnergy: true`.
- `CardFunctionResult` gains a `printing` field carrying `liveCode`, `collectorNumber` (canonical), `setReleaseDate` (joined from `SET_CATALOG` by `setId`, null when unknown), `addable`, and `unaddableReason`. `unique: "prints"` skips name dedupe, returns one result per printing, and defines `totalMatching` as the count of matching printings after facets before limit; `limit` applies to printing rows. Ordering in **printing mode only** (`unique: "prints"` and `CardBuilderSearch` literal Cards search) is deterministic: exact name/number match first, then set release date descending (unknown last), regulation mark descending (null last), set name, collector number numeric/lex, and `docId`. Builder Function mode orders by fused score/playRate/dense/sparse/usage/matchedStrength first and uses the same printing tie-breakers after score. Default `unique: "names"` keeps the existing score/playRate/dense/sparse/usage/matchedStrength/regulationMark/name sort, name dedupe, `totalMatching`, and `/toolbelt/card-search` responses unchanged. Tests cover same-name printings, null release dates, counts, default names-mode preservation, and a facet-only default ordering regression test.
- The new `CardBuilderSearch` service in `@pokedojo/db` exposes `search` with query `{ mode: "cards" | "function", text, filters, facets/clicked+materialized state, limit }`; Cards mode uses literal matching with zero parser/embed calls, Function mode delegates to `CardFunctionSearch` with `unique: "prints"` and the accepted text-authoritative state. Both return `CardFunctionResult[]` printing rows plus `textFacets`, `totalMatching`, and parsed state. The `/api/card-search` resource route is the thin adapter.

### Error and boundary paths

- Search service failures render an inline `Callout` with retry, not a blank list or thrown boundary.
- Save field errors (`decklistText`, `format`, `ruleset`) render through existing field-error handling.
- Auth/workspace gating stays on the existing `WorkspaceGate` and `authorizeMutation` paths.
- Existing non-Standard paste editing, workspace import/export, tracker sync, and game logging behavior stays unchanged.

### System boundaries

- `packages/logic`: pure decklist builder rules (add/remove/count/copy cap, shared basic Energy helper, summary/readiness), pure literal card printing matching/filtering, card-ref derivation/addability helpers, `FacetSpec`/`matchesFacets`/`precedence.ts` regulation-mark extension, and printing sort key helpers.
- `packages/db`: shared TTL-cached Standard card pool module parameterized by `includeBasicEnergy`; `CardSearch.listBasicEnergy`; `CardFunctionSearch` `unique`/`includeBasicEnergy` options and printing fields; `CardBuilderSearch` service.
- `apps/web/app/features/card-search/facet-params.ts` and `facet-chips.ts`: additive regulation-mark codec/param and chip handling (or builder-local equivalent with precedence parity tests).
- `apps/web/app/routes/api.card-search.ts`: loader-only JSON resource route used by the builder fetcher, with Effect Schema query decoding, flag-off handling, and a normal `{ ok: true | false, ... }` envelope.
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`: tabs, draft state, loader `cardSearchEnabled` from `isEnabled("card-search", request)`, Save via existing intent, Track section extraction, `?tab=track`; `toolbelt.workshop.$deckId.$gameId.tsx` back link preserves `?tab=track`.
- `apps/web/app/features/workshop/`: builder components composed from `@pokedojo/ui` primitives; existing Workshop loaders/mutations stay the write path; `DeckMetadataFields` gains controlled support.

## Approach and tradeoffs

Chosen approach: extend the deck detail page into a two-mode workspace and add a printing-aware search service that feeds an in-memory draft, then save through the existing `DeckVersion` path.

Why it fits:

- Workshop already owns deck ownership, Workspace storage, versioning, game tracking, and auth. A second tool page would duplicate or split where decks live.
- The structured `Decklist`/`DecklistEntry` model already carries exact printing refs; the builder only needs a draft manipulation layer and a save through the existing serializer/parser round trip.
- Limitless, RK9, and PokemonCard.io show that paper lists need exact set and number. A printing-level result list and row display avoid silently wrong paper lists.
- The card search service was built to be a reusable primitive and the v2 spec explicitly deferred a client-side builder index until a deck-builder caller needed it. Reusing the service path keeps one search logic owner.

Main tradeoffs:

- Two modes in the panel add a mode switch, but keep literal lookup fast and make the LLM use explicit.
- An in-memory draft needs a navigation guard, but avoids a new server draft schema and version spam.
- Standard-only keeps search honest because only Standard has a populated pool; non-Standard users keep the paste flow rather than a broken search.
- Sharing the Standard pool cache adds a focused refactor to `CardFunctionSearch`, but avoids duplicated Firestore reads for the two search paths.

## Decisions

Settled with the human:

- **Surface:** build inside the existing Workshop deck detail page, not a new `/toolbelt/deck-builder` page (human).
- **Page organization:** persistent deck header with **Build** and **Track** tabs; Build for building/metadata, Track for games/matchups (human).
- **Draft/save:** in-memory draft with one explicit Save creating one new `DeckVersion`, dirty prompts when switching to Track or leaving (human).
- **Printing granularity:** printing-level search result rows showing set code, collector number, rarity, and Add; deck rows show set/number; multiple printings of one name allowed (human, after Limitless/RK9/PokemonCard research).
- **Ruleset scope:** Standard-only builder; non-Standard/open rulesets keep paste editing with a clear note (human).
- **Practice scope:** Build plus Track only; no opening-hand/prize shuffle or playtest table this slice (human).
- **Validation:** advisory counts/warnings and save drafts; add-time cap of 4 per card name with basic Energy exempt (human).
- **Paste import:** Build toolbar dialog with existing textarea/parser errors, replacing the draft after dirty confirmation (human).
- **Search modes:** Cards (fast literal name/set/number, no LLM) and Function (existing semantic/function search on explicit submit) with printing-level Add results and shared filters (human).

Recorded by the agent (routine, reversible, or required to honor an accepted spec):

- Align Function mode with accepted `docs/specs/2026-09-27-card-search-text-authoritative-facets.md` T1/T4 (text wins per key, non-removable parsed badges, Clear search escape hatch) rather than diverging.
- Extend `FacetSpec` additively with regulation mark and `"none"`; basic Energy ignores regulation-mark filtering; set filter maps catalog entries to `setId`. Update facet docs in `write-spec` rather than leaving the accepted search specs contradicted.
- Add an addability guard instead of widening `parseDecklist` in this slice; unsupported no-digit printings show disabled Add.
- Extract the Standard pool/cache into a shared module with TTL tests, parameterized by `includeBasicEnergy`; default Card Search passes `false`, builder passes `true` through `CardFunctionQuery.includeBasicEnergy` and `CardBuilderSearch`. Include basic Energy through `CardSearch.listBasicEnergy` only when requested.
- Extend `precedence.ts` (`FACET_KEYS`, `resolveFacets`, `shadowedKeys`, `facetValueText`) and the facet codec/chips for the regulation-mark facet so clicked marks participate in text-wins precedence and locked controls.
- Use a normal JSON success/error envelope from `/api/card-search` so errors stay inline and flag-off falls back to paste editing. The deck detail loader also reads `isEnabled("card-search", request)` for initial flag-off render.
- Use `SET_CATALOG` release dates for newest-print ordering with deterministic fallbacks.
- Make `?tab=track` concrete and update the game review back link.
- Basic Energy names move from the Deck Check route into `@pokedojo/logic` so Deck Check and builder share one rule.
- Builder UI components live under `apps/web/app/features/workshop/` and compose existing `@pokedojo/ui` primitives (`Tabs`, `Dialog`, `Field`, `Input`, `Button`, `Badge`, `Callout`, `EmptyState`, `Skeleton`, `CardFace`, `ToggleChipGroup`, `RangeInput`, `Checkbox`).
- No new domain term or ADR is needed; existing Workshop, Deck, DeckVersion, and Synced log terms cover the work.

## Rejected alternatives

- **New `/toolbelt/deck-builder` page:** rejected because Workshop already owns deck storage, auth, versions, and games; splitting would create two deck homes or duplicate persistence.
- **Name-level results with a printing chooser:** rejected after paper-list research; printing rows make set/number visible and avoid a default that can be wrong for events.
- **Add latest, edit printing later:** rejected; the default creates wrong paper lists and hides the failure.
- **Server-side working draft:** rejected for the first slice; new draft storage, actions, and multi-device conflict handling outweigh refresh survival.
- **Auto-save on every card click:** rejected; it floods immutable `DeckVersion` history.
- **Strict save gate:** rejected; Workshop is draft-friendly and players iterate before a list is legal.
- **Widening `parseDecklist` grammar for `PR-SW` now:** rejected for this slice because it changes every decklist caller; eligibility guard keeps save safe and the follow-up can extend the parser with its own spec.
- **Doing non-Standard or full playtest now:** rejected as larger, separate workstreams.

## Repo facts

- Deck detail route and current layout: `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` (deck form, matchups, games; `DeckForm` submits the existing `save-deck` intent to the existing action). Game route hardcodes back link at `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx:43`.
- Write path: `apps/web/app/features/workshop/mutations.ts:216-278` (`saveDeck` parses `decklistText`, compares round-tripped decklists, creates one `DeckVersion` only on list change); `save-deck` action in the deck route maps errors.
- Read path: `apps/web/app/features/workshop/loaders.ts` exposes `loadDeckDetail`, lineage, games, current version.
- Metadata and primitives: `apps/web/app/features/workshop/DeckMetadataFields.tsx` owns ruleset/format state internally with no controlled props; `packages/ui/src/components/Tabs.tsx`, `Dialog.tsx`, `ConfirmDialog.tsx`, `CardFace.tsx`, `Button.tsx`, `Field.tsx`, `Textarea.tsx`, `ToggleChipGroup.tsx`, `RangeInput.tsx`, `Checkbox.tsx`.
- Decklist model and text format: `packages/types/src/decklist.ts`; `packages/logic/src/decklist/parser.ts` (`CARD_LINE_RE` requires a digit in collector number); `packages/logic/src/decklist/serialize.ts`; `parseDecklist` returns line errors and structured sections; `serializeDecklist` writes canonical TCG Live text.
- Existing DeckList renderer: `apps/web/app/features/decklist/DeckList.tsx` renders read-only sections/rows with card links and Copy list; builder needs its own interactive rows rather than overloading article usage.
- Card Search: `apps/web/app/routes/toolbelt.card-search.tsx` uses `CardFunctionSearch`; `packages/db/src/queries/card-function-search-live.ts` builds a closure-private TTL-cached Standard legal pool (`poolCache`, lines 131-146), uses `keepLatestPerName` dedupe, and `toCardFace` omits `liveCode`; `CardFunctionQuery` has no `unique` field; `CardFunctionResult` carries `CardFace` (no ref/liveCode) and `totalMatching` is distinct names before limit.
- Card data: `packages/db/src/queries/card-search.ts` `CardSearchResult` has `liveCode` (nullable), `localId` (nullable), `setId`, `setName`, `rarity`, `regulationMark`; `CardSearch.listStandard` filters `regulationMark >= "H"` (`card-search-firestore.ts:165-180`); `getByRef`/`listStandard`/`searchByTokens` exist; no `listBasicEnergy` exists yet. `pnpm ops cards --id MEE-1 --json` and `--id SVE-9 --json` on 2026-12-23 returned Grass Energy with `regulationMark: null`, `category: "Energy"`, `energyType: "Normal"`.
- Basic Energy rule currently lives in `apps/web/app/routes/toolbelt.deck-check.tsx` (`BASIC_ENERGY_NAMES`); Deck Check computes totals/legality in the route (`toolbelt.deck-check.tsx:170-174`) and does not enforce copy limits.
- Facets and filters: `packages/logic/src/card-function/facets.ts` defines OR/AND facet matching over `FacetCardInput` (no `regulationMark`/name); `packages/logic/src/card-function/types.ts` defines `FacetSpec`; `FACET_KEYS`/`resolveFacets`/`shadowedKeys`/`facetValueText` in `precedence.ts` enumerate keys manually; `facet-params.ts` has no regulation-mark key and its `set` param is tcgdex `setId`; `facet-chips.ts` has no regulation-mark handling; `FilterDialog.tsx` exposes category/trainerType/type/stage/mechanic/ability/HP/weakness/resistance/function, not set/rarity/regulation mark/attack cost/retreat. `facet-chips.ts` already supports set/rarity/attack cost/retreat chip labels.
- Accepted search specs: `docs/specs/2026-09-27-card-search-text-authoritative-facets.md` T1/T4 (text wins per key, non-removable parsed badges, Clear search escape hatch); `docs/specs/2026-08-25-card-function-search-regulation-mark.md` deferred regulation-mark facet UI; `docs/specs/2026-09-18-card-search-v2.md` D12 dropped regMark query pair and deferred client-side index until a deck-builder caller needs it.
- Set catalog: `packages/logic/src/set-catalog/catalog.generated.ts` carries `releaseDate`, `liveCode`, `tcgdexId`, `paddingWidth`; `SET_BY_LIVE_CODE`/`SET_BY_TCGDEX_ID` lookups exist.
- Existing specs: `docs/specs/2026-07-06-deck-workshop.md` listed "No card-search deck editor" as a v1 non-goal; `docs/specs/2026-08-18-card-function-search.md` names deck building as a future caller.
- External research (2026-12-23): Limitless Deck Builder (`my.limitlesstcg.com/builder`) has Card Search, Favorites, Notes, Save/Share/Playtest, deck search, printing-aware card search syntax; RK9 Deck List Creator warns exact set/number matters for paper lists and supports PTCGL import, tap-to-add-multiples, language, live legality totals; PokemonCard.io has deep Add Cards filters, 0/60 counts, import/export, test hand/prizes.
- Baseline: local checkout `1c48346a`, `origin/main` `41c38245`; `pnpm --filter web test` passed 80 files / 685 tests on the local checkout; `pnpm typecheck` passed 11 tasks earlier in this session. Implementation should start from a worktree on `origin/main`.
- E2E constraint: the `workshop` Playwright project runs against emulated Firestore (no card catalog seeded); the `content` project uses real dev Firestore card data with a known Auth backend mismatch (#496). Builder E2E should mock the search resource response with deterministic printings while unit/route tests exercise the real search service.
- Related open issue returned to Ready: #113 (content/tool cross-linking) remains untouched while this work proceeds.

## Planning lenses

- **Lenses:** UI (deck detail tabs, search controls/results, decklist rows, paste dialog, validation summary, loading/empty/error states, mobile layout), API (new loader-only `/api/card-search` route, existing `save-deck` action and `saveDeck` contract, `CardFunctionQuery`/result printing contract, game-review return link), data (Workshop `Decklist`/`DeckVersion` reads/writes, shared cached Standard card pool, basic Energy query, facet matching/precedence, set catalog dates). Triggers: `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`, `apps/web/app/features/workshop/`, `apps/web/app/routes/api.card-search.ts`, `packages/db/src/queries/card-*.ts`, `packages/logic/src/card-function/`, `packages/logic/src/decklist/`.
- **Reused pieces:**
  - UI: `packages/ui/src/components/Tabs.tsx`, `Dialog.tsx`, `ConfirmDialog.tsx`, `Field.tsx`, `Input.tsx`, `Textarea.tsx`, `Button.tsx`, `Badge.tsx`, `Callout.tsx`, `EmptyState.tsx`, `Skeleton.tsx`, `CardFace.tsx`, `ToggleChipGroup.tsx`, `RangeInput.tsx`, `Checkbox.tsx`; existing `apps/web/app/features/decklist/DeckList.tsx` row/card-link/copy patterns; `apps/web/app/features/workshop/DeckMetadataFields.tsx` extended with controlled props; existing Workshop page shell and `WorkspaceGate`/`useNotify` patterns. Loading/empty/error expectations: search shows pending `Skeleton`/spinner, `EmptyState` for zero results, inline `Callout` with retry for failures; save shows `Button isLoading` plus inline field errors; paste dialog shows inline parser errors; Track keeps existing empty/error states.
  - API: existing `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` loader/action and `save-deck` intent, `apps/web/app/lib/workshop.server.ts` `authorizeMutation`/`decodeForm`/`failure`/`runMutation`, `apps/web/app/lib/run-effect.ts` loader/action patterns, `apps/web/app/features/workshop/InboxPage.tsx` `useFetcher().load` resource-route pattern, `packages/logic/src/card-function/types.ts` `CardFunctionQuery`/`CardFunctionResult` additive extension, existing `CardFunctionSearch` service contract. Compatibility note: new query options default to `unique: "names"` and `includeBasicEnergy: false`; default `/toolbelt/card-search` requests and responses stay compatible; no route rename or existing action schema removal.
  - Data: existing `packages/types/src/decklist.ts` `Decklist`/`DecklistEntry`, `packages/logic/src/decklist/parser.ts`/`serialize.ts`, `WorkspaceStore` and `DeckVersion` save path (`apps/web/app/features/workshop/mutations.ts`), `CardSearch` repository (`packages/db/src/queries/card-search.ts`/`card-search-firestore.ts`), `CardFunctionSearch` service (`packages/db/src/queries/card-function-search-live.ts`), facet matching/precedence (`packages/logic/src/card-function/facets.ts`/`precedence.ts`), `SET_CATALOG`/`SET_BY_TCGDEX_ID` (`packages/logic/src/set-catalog/`). No storage migration or backfill: existing deck/version docs remain readable and seeded drafts keep stored refs.
- **Missing shared pieces:**
  - UI: builder-specific search panel, filter panel, interactive printing decklist rows, save/dirty header, paste dialog wrapper, and readiness summary under `apps/web/app/features/workshop/builder/` (or adjacent feature files); `DeckMetadataFields` controlled API. Early slice: **Slice 1** (Function mode additions in Slice 2). Create as feature compositions of existing primitives, not new primitives, because the controls already exist. Acceptance/verification/docs: component tests named in Slice 1/2/3 and UI guidelines; no new shared primitive or Storybook requirement.
  - API: loader-only JSON `/api/card-search` route + query/response schemas (`apps/web/app/routes/api.card-search.ts`), `CardBuilderSearch` service contract, `CardFunctionQuery`/`CardFunctionResult` additive options/printing fields. Early slices: **Slice 1** for route, Cards mode, `includeBasicEnergy`, and printing fields; **Slice 2** for `unique: "prints"` Function mode and accepted precedence state. Verification: route/db tests named in slices; docs update in Slice 2 for additive facet/query contracts. No new client library; reuse `useFetcher().load` and Effect Schema.
  - Data: shared TTL-cached Standard pool module parameterized by `includeBasicEnergy` (extracted from closure inside `card-function-search-live.ts`; reason: two services need the same pool/cache and the existing cache is not exported), `CardSearch.listBasicEnergy`, shared `isBasicEnergyName`, `FacetSpec`/`matchesFacets`/`precedence.ts`/codec regulation-mark extension, `SET_CATALOG` release-date sort key. Early slice: **Slice 1** (extend `unique: "prints"` Function behavior in Slice 2). Acceptance/verification: cache TTL/reuse and default-pool regression tests, basic Energy null-mark tests, facet precedence/parity tests named in Slice 1/2. No schema migration or backfill.
  - Pattern conflict note: `DeckMetadataFields` is uncontrolled while the builder needs controlled dirty state; dominant repo pattern is controlled inputs with explicit state in builder routes (`DeckForm` uses FormData/uncontrolled). Extending `DeckMetadataFields` with optional controlled props preserves the existing uncontrolled create form and avoids a new duplicate component; recorded as the routine choice for this plan.

## Slices

### Slice 1: Build/Track tabs with printing-aware Cards search and save

- **Value:** A player can open a Standard deck, find a specific printing by name/set/number, add or remove copies, paste a list, see exact set/number rows, save one new version, and still log/track games on Track.
- **Scope:**
  - Shared `isBasicEnergyName` and basic Energy spelling set in `packages/logic` (move Deck Check off its local list); pure decklist builder helpers (add/remove/set count, exact printing key, copy cap with basic Energy exemption, readiness summary); canonical ref/addability derivation with round-trip guard; literal card query matcher; printing sort keys using `SET_CATALOG` release dates; `FacetSpec` regulation-mark/`none` extension with `matchesFacets`, `precedence.ts`, and facet codec/chip support.
  - Extract the shared TTL-cached Standard pool (legal pool + legal names, plus `CardSearch.listBasicEnergy` when `includeBasicEnergy` is true) in `@pokedojo/db`; add `CardSearch.listBasicEnergy`; keep basic Energy in the builder pool despite null marks while default Card Search remains unchanged. Add test seam/clock.
  - Printing-level Cards search in `CardBuilderSearch` (standard pool with `includeBasicEnergy: true` + literal matching + shared filters + zero parser/embed calls) and loader-only `/api/card-search` JSON envelope route with flag-off and service-error handling.
  - Deck detail restructure: persistent header, `Tabs` Build/Track, canonical `?tab=build|track`, loader `cardSearchEnabled`, Build draft state seeded from current version, controlled metadata support, Track moving existing matchups/games/Add game, game review back link preserving Track, non-Standard and flag-off paste fallback with notes, explicit Standard<->non-Standard dirty ruleset-switch behavior.
  - Printing result list with Add/addable-disabled reasons, interactive Builder decklist rows with set code/number and +/-/remove, copy cap feedback, Save via existing `save-deck` action with draft payload, Save-and-continue/Discard/Cancel guard, beforeunload warning, paste dialog with inline parser errors and dirty confirmation.
- **Behavior and failure paths:** listed above for search idle/loading/empty/error, add cap, unaddable printings, invalid paste preserves draft, save failure preserves draft, unsaved dialog, ruleset switch, flag-off/non-Standard fallback.
- **Acceptance criteria:** Build/Track tabs render and `?tab=track` works; Standard deck can add two printings of the same name up to four total; null-mark Grass Energy is searchable and can exceed four copies; `PR-SW` and null-ref printings cannot be added and explain why; `TG017` and padded numeric `076` add canonically; save creates one version and unchanged save does not; paste valid/invalid behavior in builder dialog and paste-fallback mode (valid paste creates one version, invalid paste shows decklistText error while preserving draft); non-Standard and flag-off decks edit via paste on initial render and save their paste text as `decklistText`; Track game logging and game-review return link work; Cards mode makes zero parser/embed calls; default `/toolbelt/card-search` pool/results/ordering are unchanged.
- **Verification (named tests/commands):**
  - `pnpm --filter @pokedojo/logic test` for builder helpers, basic Energy names, ref canonicalization (`076` -> `76`, `TG017`, `PR-SW` disabled, null refs), canonical printing-key matching against padded saved refs (`SSP 058` + `SSP 58`), FacetSpec regulation-mark/none matching and precedence (`resolveFacets`, `shadowedKeys`, `facetValueText`), basic Energy mark bypass, sorting with release dates, copy cap.
  - `pnpm --filter @pokedojo/db test` for `listBasicEnergy`, shared pool cache TTL/reuse keyed by `includeBasicEnergy`, regression tests that default Card Search pool/results exclude basic Energy and facet-only names-mode ordering stays unchanged, `CardBuilderSearch` Cards mode literal matching/filter parity, zero parser/embed calls (mocked parser/Vertex throw or spies), null-mark basic Energy inclusion in builder mode, route/service error mapping.
  - `apps/web/app/features/card-search` / new `api.card-search-route.test.ts` for `/api/card-search` envelope success/invalid/unavailable/disabled responses and facet codec/chip round-trip including regulation mark.
  - Component tests for tab URL state, loader `cardSearchEnabled: false` initial paste fallback, draft dirty predicate (metadata + decklist), Save-and-continue payload from builder and paste modes, Standard->non-Standard->Standard dirty switch preserving serialized draft and invalid-paste state save/save-and-continue, padded saved-ref seed/add/no-op/one-version behavior, paste dialog, paste-fallback Save with valid text (submits paste text, creates one version) and invalid text (shows decklistText error and preserves draft) for non-Standard and flag-off, add/remove/cap/unaddable rows, search idle/loading/empty/error/retry, flag-off fallback.
  - Playwright `workshop` project with mocked search endpoint: create deck -> add specific printing -> add/remove/cap -> save -> export workspace bundle or route assertion that one new version exists -> unchanged metadata-only save adds no version -> Track -> log game -> Back link lands on `?tab=track`; paste import; unsaved guard; non-Standard fallback; validation not yet.
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Docs updates:** plan/spec only; no operator docs change.
- **Depends on:** none.
- **Rollback or stop:** revert the slice; existing paste form remains the fallback for Standard until the builder ships.

### Slice 2: Function search and shared filters in the builder

- **Value:** A player can describe what a card does (for example "heal a big ex") inside Build, see parsed facets and printing-level results, and add one without leaving the deck.
- **Scope:**
  - Extend `CardFunctionSearch` with `unique?: "names" | "prints"` (default `"names"`) and the `printing` result fields (`liveCode`, canonical `collectorNumber`, `setReleaseDate`, `addable`, `unaddableReason`); printing mode skips `keepLatestPerName`, counts `totalMatching` by printings, applies limit per printing, and uses the deterministic printing tie-break order; default name mode and all existing card-search tests unchanged.
  - Function mode in the builder search panel with explicit submit, pending state, accepted T4 parsed facet behavior (non-removable badges, text-wins precedence, locked controls, Clear search keeps clicked filters), shared builder filter panel (set catalog mapping to `setId`, regulation mark, type, trainer subtype, stage, rarity, mechanic, ability, HP, weakness, resistance, attack cost, retreat), and Add through the same draft action.
  - Materialized query state in the builder so changing a non-shadowed clicked filter does not re-parse or widen the query; clearing search drops query/parsed state; `CardBuilderSearch` Function mode delegates with `unique: "prints"` and accepted precedence.
- **Behavior and failure paths:** Function parse/embedding failure shows inline error/retry and keeps prior results or empty state; parsed facets are badged and locked per T4; clicked shadowed filters stay inactive but retained; clear search resets query state; no parser calls on keystrokes; results stay printing-level; basic Energy inclusion/regulation filter behavior matches Cards mode.
- **Acceptance criteria:** Cards mode results are unchanged by `unique` option; Function mode with a real/mocked query returns printings with set code/number; conflicting clicked and parsed facet keys obey text-wins with parsed badges and Clear search; filters apply consistently in both modes including set mapping and regulation mark; parsed chips cannot be individually revoked; failures are inline with retry.
- **Verification (named tests/commands):**
  - Existing `toolbelt.card-search` route/render tests and `card-function-search-live.test.ts` remain green with default `unique: "names"` and `includeBasicEnergy: false`, including a named facet-only default ordering regression test; new db tests for `unique: "prints"` row shape, `includeBasicEnergy: true` builder pool, `totalMatching` printing count, limit/printing ordering, null release dates, and text-wins vs clicked facets.
  - Precedence tests for Function mode: conflicting clicked type or regulation-mark facet is shadowed and locked, parsed badges non-removable, Clear search preserves clicked filters, filter change uses materialized state and does not re-parse, and Cards/Function modes apply the same regulation-mark and set mapping semantics.
  - Component tests for mode switch, submit pending/empty/error/retry, parsed chip lock, shared filter controls (set live-code/name mapping, regulation mark, basic Energy bypass), and Add.
  - Playwright Function mode E2E with mocked search endpoint covering parsed badges, filter lock, and Add; `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Docs updates:** update facet documentation in the spec for the additive regulation-mark facet and precedence/codec touchpoints, note the accepted T4 alignment, and document `includeBasicEnergy` default exclusion so Card Search behavior is explicitly unchanged.
- **Depends on:** Slice 1 (search panel, draft, Add).
- **Rollback or stop:** remove Function mode toggle and `unique: "prints"` usage; Cards builder remains.

### Slice 3: Advisory validation, polish, and end-to-end coverage

- **Value:** The builder clearly reports deck readiness and copy/60-card warnings, handles empty/error/edge states cleanly, and covers the full build-practice-track loop in tests.
- **Scope:**
  - Readiness summary in Build/header: `X/60`, section counts, over-copy warnings across printings, missing-basic/legality note linked to Deck Check where available, and clear Ready/needs-work state; save remains unblocked.
  - Polish empty states, add-disabled copy-limit labels, card row set/number readability, Copy list, dialog confirmations, and mobile layout using existing primitives and semantic tokens.
  - Update feature documentation (`docs/INDEX.md` feature row and new spec reference) and finish Playwright coverage for build -> save -> track/log game, paste import, unsaved guard, non-Standard fallback, version count, add/remove/cap, printing selection, validation warnings, and Track return.
- **Behavior and failure paths:** over-limit pasted list shows warnings and remains editable; saving incomplete deck succeeds; Deck Check link is available; validation text stays understandable for a 14-year-old player.
- **Acceptance criteria:** warnings match the pure helper tests; save draft behavior preserved; all existing Workshop E2E and unit behavior stays green; manual QA checklist on #125 passes.
- **Verification (named tests/commands):**
  - Logic/component tests for readiness (`X/60`, section totals, over-copy across printings, basic Energy exemption, missing Basic/legality note), validation warnings after paste, save-incomplete success.
  - Playwright `workshop` flow asserting version count via workspace export/bundle after one builder save and after a metadata-only save, add/remove/cap at four, printing selection, paste valid/invalid, unsaved save/discard prompt, validation warning text, and non-Standard fallback; mocked search endpoint remains deterministic.
  - Full `pnpm lint`, `pnpm typecheck`, `pnpm test`, and web coverage check; manual QA steps on #125.
- **Docs updates:** `docs/specs/2026-12-23-deck-builder.md` (written in `write-spec`), `docs/INDEX.md` feature row, and plan status after release.
- **Depends on:** Slice 1 and Slice 2.
- **Rollback or stop:** revert validation UI polish; core builder and Function mode remain usable.

## Risks and stop points

- **Printing identity drift:** `CardSearchResult.localId` can be padded and `liveCode`/`localId` can be null; a no-digit collector number like `PR-SW` cannot round-trip through `parseDecklist`. Stop and fix if the addability helper cannot prove `parseDecklist(serializeDecklist(entry))` equals the entry for padded numeric, `TG017`, and disabled `PR-SW`/null-ref cases. Do not silently add unrepresentable printings.
- **Basic Energy pool omission and Card Search regression:** basic Energy cards have null marks and are excluded by `listStandard`; stop if the shared pool does not include them through `listBasicEnergy` when `includeBasicEnergy: true`, or if default Card Search pool/results change at all. Test null-mark Grass Energy over four copies and default Card Search exclusion.
- **Regulation-mark facet drops silently:** adding the facet without updating `precedence.ts` and the codec/chips would let text shadowing or filter locks ignore clicked marks; stop if `resolveFacets`/`shadowedKeys` tests fail or marks disappear from chip/codec round trips.
- **Flag-off initial render:** the deck detail route is not flag-gated, so the loader must read `isEnabled("card-search", request)`; stop if flag-off decks render the builder initially instead of the paste fallback (API disabled envelope alone is not enough).
- **Paste-fallback payload regression:** paste mode must submit its textarea text as `decklistText`, not the stale structured draft; stop if valid paste save, invalid paste error, Standard-invalid-paste save-and-continue, or flag-off/non-Standard save behavior differs.
- **Default Card Search ordering change:** new printing ordering must apply only to `unique: "prints"`/builder searches; stop if default names-mode facet-only ordering tests fail.
- **Padded saved-ref duplication/version churn:** saved versions can hold padded refs like `SSP 058` while search refs canonicalize to `SSP 58`; stop if canonical printing-key matching creates duplicates, rewrites stored refs unexpectedly, or makes an unchanged seeded save create a version.
- **Accepted facet semantics:** Function mode must follow the accepted 2026-09-27 T1/T4 rules; stop if the plan/implementation drifts to removable parsed facets or unioned clicked filters without a recorded human decision and spec amendment.
- **Shared cache extraction cost:** the existing Standard pool cache is closure-private; stop if extraction cannot preserve cache reuse/TTL tests, rather than silently duplicating Firestore reads.
- **Search performance/cost:** Cards mode must never invoke the parser or embedding service; Function mode must parse only on explicit submit/new query and reuse materialized state across filter changes. Stop if any typing path triggers parser/embedding calls.
- **Search error contract:** `/api/card-search` must return a normal JSON envelope for expected failures and flag-off, because `runLoader` throws `Response` and would otherwise surface an ErrorBoundary; stop if tests cannot render inline retry and fallback states.
- **Metadata draft and ruleset switch:** `DeckMetadataFields` is currently uncontrolled; stop if controlled support cannot keep dirty state, Save-and-continue payload, and Standard<->non-Standard draft preservation consistent. Tests must cover both directions and dirty save.
- **E2E data gap:** the workshop Playwright project has emulated Firestore without cards. Use mocked search responses for E2E while covering real search in db/route tests; do not move card data into production or weaken service coverage.
- **Unsaved-changes complexity:** `useBlocker`/`useBeforeUnload` plus a three-action dialog can have edge cases with fetcher saves and Track navigation. Stop if save-and-continue cannot be made deterministic; fall back to forcing save/discard before switching with explicit tests.
- **Scope pressure:** opening-hand/prize test, playtest table, non-Standard search, and Limitless filter syntax are follow-ups; keep them out of this plan.

## Open questions

None. The settled product decisions are recorded above; accepted spec alignment and implementation details are recorded in Decisions.

## Follow-up candidates

- Opening hand and prize test panel after builder save/export lands (from #125 decision; separate slice).
- Playtest/tabletop mode after a future design pass, if it belongs in Dojo or Workshop.
- Expanded/GLC search pool work if non-Standard builder demand appears.
- Extend `parseDecklist` grammar for no-digit collector numbers such as `PR-SW`, with its own spec and caller audit.
- Revisit #113 cross-linking after the builder exists, so links land on a complete tool loop.
