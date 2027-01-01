---
title: Show labeled example results on Card Search and Deck Check
status: superseded
date: 2027-01-01
---

# Show labeled example results on Card Search and Deck Check

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/632
- Plan: `docs/plans/2027-01-01-example-results.md` (status: active; approved by Chris on 2027-01-01 with "Approved")
- Glossary and ADRs: None. No new domain term or architecture decision; follow existing `Facet`, `Card function`, `Deck export format`, and UI primitive rules in `CONTEXT.md` and `docs/agents/ui-guidelines.md`.

## Change summary

Add static, clearly labeled example results to the initial state of `/toolbelt/card-search` and `/toolbelt/deck-check`, each paired with a one-click action that runs the real deterministic example through the existing page contract. Card Search previews Boss's Orders as a Standard `gust` function result and links to the facet-only URL `/toolbelt/card-search?fn=gust&ruleset=standard`, which runs no parser, embedding, or quota charge. Deck Check previews the verified summary and representative rows of the shared Dragapult Dusknoir 60-card sample deck and posts that deck through the existing action using a hidden `Input type="hidden"` field. The sample deck moves into one shared module used by both Deck Check and `/showcase`.

No loader, action, query, schema, backend, flag, or route contract changes. The examples render from local constants on initial load and disappear once a query, result, or error exists. The UI work follows `ui-engineering`: reuse `Panel`, `Badge`, `Button`, `ButtonLink`, `CardFace`, `Input`, and existing result markup; add semantic tokens only; include pending states and accessible names.

## Code touchpoints

### Slice 1: Card Search

- **New `apps/web/app/features/card-search/example-result.ts`**
  - Export `CARD_SEARCH_EXAMPLE_HREF = "/toolbelt/card-search?fn=gust&ruleset=standard"`.
  - Export `CARD_SEARCH_EXAMPLE_RESULT: CardFunctionResult` using the verified registry snapshot for Boss's Orders:
    - `card`: `name: "Boss's Orders"`, `effect: "Switch in 1 of your opponent's Benched Pokémon to the Active Spot."`, `image: "https://storage.googleapis.com/cdn.pokedojo.pro/me01/114.jpg"`, `localId: "114"`, `setId: "me01"`, `setName: "Mega Evolution"`, `rarity: "Uncommon"`, `regulationMark: "I"`, `trainerType: "Supporter"`, `category`-independent `CardFace` fields `abilities: null`, `attacks: null`, `energyType: null`, `evolveFrom: null`, `hp: null`, `resistances: null`, `retreat: null`, `stage: null`, `subtypes: null`, `suffix: null`, `types: null`, `weaknesses: null`.
    - `cardId: "me01-114"`, `category: "Trainer"`, `name: "Boss's Orders"`, `regulationMark: "I"`, `setName: "Mega Evolution"`, `stage: null`, `types: null`, `playRate: 0.91358`, `matchedArchetypes: []`, and `score: 0` as a non-rendered fixture placeholder.
    - `matchedEntries`: one primary `{ confidence: 1, function: "gust", primary: true, scope: "bench-to-active", source: "supporter", strength: 0.95, target: "opponent-pokemon" }`.
    - `printing`: `{ addable: true, collectorNumber: "114", liveCode: "MEG", ref: { collectorNumber: "114", setCode: "MEG" }, setReleaseDate: "2025-09-26" }`.
- **New `apps/web/app/features/card-search/CardSearchResultItem.tsx`**
  - Export `CardSearchResultItem({ result }: { result: CardFunctionResult })`.
  - Move the existing `<li>` result rendering from `apps/web/app/routes/toolbelt.card-search.tsx:394-426` into this component, including `CardFace card={result.card} zoomOnHover`, the primary/secondary `Badge` rows, play-rate line (`in ~{Math.round(result.playRate * 100)}% of decks`), and archetype line. Move the `SOURCE_LABEL` record from the route into this component. Preserve exact markup, classes, and text.
- **New `apps/web/app/features/card-search/CardSearchExample.tsx`**
  - Export `CardSearchExample()` rendering a labeled region `section` with `aria-labelledby="card-search-example-heading"` and `Panel className="mt-8 border-dashed bg-surface-sunken/30"` (or equivalent existing semantic token classes).
  - Header row includes `<h2 id="card-search-example-heading">Example result</h2>` and `<Badge variant="outline">Example</Badge>`; helper copy is exactly `Sample data, not a live result.` in `text-content-subtle`.
  - Render one `CardSearchResultItem` inside a `ul`/`li`-compatible list using `CARD_SEARCH_EXAMPLE_RESULT`.
  - Action is `<ButtonLink href={CARD_SEARCH_EXAMPLE_HREF} size="sm" variant="outline">See gust cards in Standard</ButtonLink>`.
- **Modify `apps/web/app/routes/toolbelt.card-search.tsx`**
  - Import `CardSearchExample` and `CardSearchResultItem`; remove the now-unused `CardFace` import and the inline `SOURCE_LABEL`/result-item markup while keeping all other imports used by filters, skeleton, empty state, and chips.
  - In the non-searching branch (after `FilterDialog`, around line 364), render `{!hasQuery ? <CardSearchExample /> : null}` before the existing result-count, empty-state, and result-list blocks. When `hasQuery` is true, do not render `CardSearchExample`.
  - Replace the inline `results.map` body with `<CardSearchResultItem key={r.cardId} result={r} />`. Keep the existing result count, empty state, active chip behavior, and loader untouched.
- **Modify tests**
  - Update `apps/web/app/features/card-search/card-search-render.test.tsx` initial-state test to assert the labeled example and action href; add or extend query/result tests to assert the example is absent when a query or filter is active.
  - Add an E2E case in `apps/web/tests/e2e/toolbelt-card-search.spec.ts` for the initial example and clicking through to the real gust result.

### Slice 2: Deck Check

- **New `apps/web/app/features/toolbelt/sample-deck.ts`**
  - Define `SampleDeck` shape `{ readonly body: string; readonly name: string; readonly note: string }` and export `SAMPLE_DECK` with the exact body, name `Dragapult Dusknoir`, and note currently at `apps/web/app/features/showcase/demo-artifacts.ts:210-243`.
  - Move the 29-line body string verbatim, preserving every card line, section header, blank line, and `Total Cards: 60`.
- **Modify `apps/web/app/features/showcase/demo-artifacts.ts`**
  - Import `SAMPLE_DECK` from `~/features/toolbelt/sample-deck`; keep the exported `DecklistArtifact` interface and `DECKLISTS` export compatible by exporting `DECKLISTS: readonly DecklistArtifact[] = [SAMPLE_DECK]` (or importing the type structurally). Preserve showcase output byte-for-byte.
- **New `apps/web/app/features/deck-check/DeckCheckResults.tsx`**
  - Export `CardLegality` interface (the current shape at `apps/web/app/routes/toolbelt.deck-check.tsx:22-31`) and `DeckCheckSummary` `{ deckSizeValid: boolean; rotated: number; standardLegal: number; total: number; unknown: number }`.
  - Move the summary bar markup (`toolbelt.deck-check.tsx:250-288`) into exported `DeckCheckSummaryBar({ summary }: { summary: DeckCheckSummary })`, preserving all status icons, counts, and strings.
  - Move `CardRow` and `SectionResults` (`toolbelt.deck-check.tsx:313-357`) into exported components with the same props and markup (`CardRow` accepts `card?: CardLegality; entry: DecklistEntry`; `SectionResults` accepts `cards: readonly CardLegality[]; section: DecklistSection`). Keep exact status icon, token, count, set code, and regulation-mark rendering.
- **New `apps/web/app/features/deck-check/DeckCheckExample.tsx`**
  - Export `DeckCheckExample({ isSubmitting }: { isSubmitting: boolean })` rendering a labeled region `section` with `aria-labelledby="deck-check-example-heading"` and a `Panel` (distinct bordered panel, e.g. `border-dashed bg-surface-sunken/30`).
  - Header uses `<h2 id="deck-check-example-heading">Example result</h2>`, `<Badge variant="outline">Example</Badge>`, and exact helper copy `Sample data, not a live result.`.
  - Render static `EXAMPLE_SUMMARY = { deckSizeValid: true, rotated: 0, standardLegal: 60, total: 60, unknown: 0 }` through `DeckCheckSummaryBar`.
  - Render three representative static rows through `CardRow`:
    1. `Dreepy`, count `4`, `TWM 128`, `isStandardLegal: true`, `isExpandedLegal: true`, `regulationMark: "H"`.
    2. `Boss's Orders`, count `4`, `MEG 114`, `isStandardLegal: true`, `isExpandedLegal: true`, `regulationMark: "I"`.
    3. `Basic Psychic Energy`, count `4`, `SVE 5`, `isStandardLegal: true`, `isExpandedLegal: true`, no `regulationMark`.
  - Render `<Form method="post">` with `<Input name="decklist" type="hidden" value={SAMPLE_DECK.body} />` from `@pokedojo/ui` and `<Button className="w-full justify-center" isLoading={isSubmitting} type="submit">Check this sample deck</Button>`.
- **Modify `apps/web/app/routes/toolbelt.deck-check.tsx`**
  - Import `DeckCheckExample`, `DeckCheckSummaryBar`, `SectionResults`, and `type CardLegality` from the feature modules; remove local `CardLegality`, summary bar, `CardRow`, and `SectionResults` definitions and unused icon imports.
  - Keep the input `<Form method="post">`, `Field`, `Textarea`, submit `Button`, Limitless link, action, loader-free route behavior, and `meta` unchanged.
  - Replace the results panel content with: error `Callout`, live result using `DeckCheckSummaryBar` plus `SectionResults` map, and `{!result && !error && <DeckCheckExample isSubmitting={isSubmitting} />}` instead of the old placeholder `div` at lines 301-305.
- **Modify tests**
  - Add `apps/web/app/features/deck-check/deck-check-render.test.tsx` covering the initial labeled preview, the hidden field value, and example submission through a stub action (success replaces the preview; submitted `decklist` equals `SAMPLE_DECK.body`; pending state is shown).
  - Extend `apps/web/app/features/deck-check/deck-check-route.test.ts` with a sample-deck action test.
  - Keep the existing `apps/web/app/features/showcase/demo-artifacts.test.ts` 60-card parse test as the single parse test; do not add a duplicate sample-deck test file.
  - Add an E2E case in `apps/web/tests/e2e/toolbelt-deck-check.spec.ts` for the labeled preview and clicking `Check this sample deck` in the content project.

## Data and interface shapes

- `CARD_SEARCH_EXAMPLE_HREF`: exact string `/toolbelt/card-search?fn=gust&ruleset=standard`; no `q`, `m`, `v`, `t`, or `count` parameters. Parsing through `parseSearchParams` yields `q: ""`, `facets: { functions: Set({ function: "gust" }) }`, `ruleset: "standard"`, `materialized: false`; `CardFunctionSearchLive` does not call `cachedParse`, `cachedEmbed`, or quota because `text` and `freeText` are empty.
- `CARD_SEARCH_EXAMPLE_RESULT`: `CardFunctionResult` from `@pokedojo/logic`; no runtime decode or fetch, no new schema. It mirrors the existing `CardFunctionResult` fixture shape used by `card-search-render.test.tsx` and `card-search-route.test.ts`.
- `CARD_SEARCH_EXAMPLE_RESULT.card` is a complete `CardFace` using the verified registry fields above. `CardSearchResultItem` renders the same visual output for static and live results.
- `SAMPLE_DECK`: `{ body, name, note }` strings; shared by `DECKLISTS[0]` in showcase and the hidden Deck Check `decklist` field. The body parses with `parseDecklist` to `computedTotal: 60`, sections `Pokémon`, `Trainer`, `Energy`, and zero errors.
- `CardLegality` and `DeckCheckSummary` are view types only; no Firestore/document schema changes. `DeckCheckSummaryBar`, `CardRow`, and `SectionResults` accept the same data the existing route renders; live `action` output remains `{ cards, parsed, summary }` unchanged.
- Hidden `Input` posts the sample deck as the existing `decklist` FormData string to `POST /toolbelt/deck-check`; no action change or new endpoint.
- No persistence, migration, cache, queue, or stored-data compatibility change.

## Test cases

### Slice 1: Card Search

1. **Initial state shows the labeled example and deterministic link** (`apps/web/app/features/card-search/card-search-render.test.tsx`, replacing/updating the current "renders the search form with no results..." test).
   - Render with `EMPTY_SEARCH`; expect `heading` level 2 `Example result`, badge `Example`, text `Sample data, not a live result.`, heading level 3 `Boss's Orders`, text matching `★ gust → opponent-pokemon` and `(Supporter)`, text `in ~91% of decks`, and link `See gust cards in Standard` with exact `href="/toolbelt/card-search?fn=gust&ruleset=standard"`.
   - Expect no `role="status"` and no `No matches` empty-state text, preserving the current initial-state contract.
   - Fails before implementation because the current route renders no example panel or action link.

2. **Active query or filter hides the example** (same file).
   - Render with `q: "heal"`/`results: [RESULT]` and separately with `facets: "cat=trainer"`/`totalMatching: 0`.
   - Expect `queryByText("Sample data, not a live result.")` and `queryByRole("link", { name: "See gust cards in Standard" })` to be absent while existing result/empty assertions still pass.
   - Fails before implementation if the example is unconditionally rendered.

3. **Blank loader still does not query** (existing `apps/web/app/features/card-search/card-search-route.test.ts`, "returns an empty result without querying for a blank search").
   - Keep this test passing; it proves initial `/toolbelt/card-search` calls no `CardFunctionSearch` and no paid work happens on load.
   - The new example data must not be loaded through the loader or search service.

4. **Example action opens the real facet result** (`apps/web/tests/e2e/toolbelt-card-search.spec.ts`).
   - Visit `/toolbelt/card-search`, assert `Example result` / `Sample data, not a live result.` / `Boss's Orders` visible and the action link present.
   - Click `See gust cards in Standard`; expect URL to include `/toolbelt/card-search?fn=gust&ruleset=standard`, `page.getByRole("status")` to show card results, `Boss's Orders` heading visible, and `Filters, 1 active` visible; expect the sample label to be hidden.
   - Fails before implementation because the link and initial panel do not exist.

### Slice 2: Deck Check

5. **Initial state shows the labeled sample preview and hidden deck field** (`apps/web/app/features/deck-check/deck-check-render.test.tsx`).
   - Render `DeckCheck` with `createRoutesStub`; expect heading level 2 `Example result`, badge/text `Example` and `Sample data, not a live result.`, `60 cards`, `60 legal`, `✓ This deck is Standard-legal!`, rows for `Dreepy`, `Boss's Orders`, and `Basic Psychic Energy` with their set codes/marks, and button `Check this sample deck`.
   - Query the hidden input directly rather than through normalized display-value matching: `const hidden = document.querySelector<HTMLInputElement>('input[type="hidden"][name="decklist"]'); if (hidden === null) expect.fail("missing hidden decklist input"); expect(hidden).toHaveAttribute("type", "hidden"); expect(hidden).toHaveValue(SAMPLE_DECK.body);`. Expect no action request was needed to render.
   - Fails before implementation because the route renders the old placeholder and no hidden deck field.

6. **Example submission posts the shared sample deck and replaces the preview** (`deck-check-render.test.tsx`).
   - Use a stub `action` that reads `await request.formData()`, records `decklist`, and returns a deferred promise; resolve it with a success result containing a distinct summary, for example `{ cards: [], parsed: { computedTotal: 1, declaredTotal: 1, errors: [], sections: [] }, summary: { deckSizeValid: false, rotated: 0, standardLegal: 1, total: 1, unknown: 0 } }`.
   - Click `Check this sample deck`; wait for captured `decklist` to equal `SAMPLE_DECK.body`; while the deferred is pending, assert the `Check this sample deck` button is disabled (`Button isLoading` driven by `navigation.state === "submitting"`) and the main submit button shows the existing pending state. Resolve the deferred; expect the live result `1 cards` / `Deck has 1 cards` to appear, and both `Sample data, not a live result.` and the example button to disappear.
   - Fails before implementation because there is no example form.

7. **Example action error path replaces the preview with the existing error Callout** (`deck-check-render.test.tsx`).
   - Use a stub `action` returning `{ error: "Line 1: Unrecognized line \"2 Boss's Orders PAL\"." }`; click `Check this sample deck`; expect `Unable to check deck` and the error text to be visible, and expect `Sample data, not a live result.` and the `Check this sample deck` button to be absent.
   - Fails before implementation because there is no example form or error interaction.

8. **Deck Check action accepts the shared sample deck** (`apps/web/app/features/deck-check/deck-check-route.test.ts`).
   - Call the existing `action` with `new FormData()` containing `SAMPLE_DECK.body`; expect `summary` `{ deckSizeValid: true, rotated: 0, standardLegal: 60, total: 60, unknown: 0 }`, `cards` length `22`, `parsed.errors` empty, and `getCard` called 19 times with the existing mocked repository. The three basic Energy entries (`Basic Fire Energy SVE 10`, `Basic Psychic Energy SVE 5`, `Basic Darkness Energy SVE 7`) short-circuit through `isBasicEnergyName` before `getCard`; assert `getCard` was not called with those refs. Also expect the three basic Energy entries are still present and marked Standard-legal in `cards`.
   - Fails before implementation if the sample deck text is malformed or not shared with the route's parser contract; it also anchors the parser compatibility done criterion.

9. **Showcase artifact remains the 60-card parse test** (`apps/web/app/features/showcase/demo-artifacts.test.ts`).
   - Keep the existing "parses the Dragapult Dusknoir decklist to exactly 60 cards" test passing with `DECKLISTS[0]` after extracting `SAMPLE_DECK`; assert total 60 and section types `["Pokémon", "Trainer", "Energy"]`.
   - No new `sample-deck.test.ts`; the showcase test remains the single parse test.

10. **Example action works in browser content E2E** (`apps/web/tests/e2e/toolbelt-deck-check.spec.ts`).
   - Visit `/toolbelt/deck-check`; expect `Example result`, `Sample data, not a live result.`, and `Check this sample deck` visible.
   - Click `Check this sample deck`; expect the example label to disappear and the live result sections to appear, including `Pokémon (23)` and `60 legal` / `This deck is Standard-legal!` (using seeded/dev Firestore).
   - Fails before implementation because the example preview/action do not exist.

11. **Existing Card Search and Deck Check behavior remains green** (`card-search-route.test.ts`, `card-search-layout.test.tsx`, `card-search-render.test.tsx`, `deck-check-route.test.ts`).
   - Existing loading, filter chip, empty state, malformed input, 30C card, and 429/header tests must continue to pass unchanged.

## Verification commands

Run from the ticket worktree `feat/632-example-results`:

- Slice 1 targeted unit/render/route tests:
  - `pnpm --filter web exec vitest run app/features/card-search/card-search-render.test.tsx app/features/card-search/card-search-layout.test.tsx app/features/card-search/card-search-route.test.ts`
  - Expected: all files and tests pass, including the new initial example and hidden-on-query assertions.
- Slice 2 targeted unit/render/route tests:
  - `pnpm --filter web exec vitest run app/features/deck-check/deck-check-route.test.ts app/features/deck-check/deck-check-render.test.tsx app/features/showcase/demo-artifacts.test.ts`
  - Expected: all files and tests pass, including the sample-deck action and example submission tests.
- Slice 1 E2E when content E2E environment is configured:
  - `pnpm --filter web exec playwright test tests/e2e/toolbelt-card-search.spec.ts --project=content`
  - Expected: the existing facet test and the new example click-through pass when local content E2E credentials and dev Firestore are available. PR CI runs only the emulator-backed workshop project; component and route tests are the PR gate. Post-merge Main CI runs content E2E against real dev Firestore, and ticket manual QA is the fallback if local content E2E is unavailable.
- Slice 2 E2E when content E2E environment is configured:
  - `pnpm --filter web exec playwright test tests/e2e/toolbelt-deck-check.spec.ts --project=content`
  - Expected: existing deck-check tests and the new sample-preview/action test pass when local content E2E credentials and dev Firestore are available. PR CI runs only the workshop project; post-merge Main CI runs content E2E, and ticket manual QA is the fallback if local credentials are unavailable.
- Repository gate:
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
  - `git diff --check`
  - Expected: every command exits 0; no type assertions, no raw controls, no semantic token violations, and no unintended files changed.
- Optional live pre-release check: `pnpm --filter web build` must pass before release if the implementation report records any build risk; the existing main CI `Build and Smoke` job is the release gate.

## Docs and generated updates

None. No new glossary term, ADR, route documentation, schema, migration, generated file, or release-note entry is required. Update only the ticket checklists and gate records through the normal stage flow.

## Rollback and stop points

- Rollback Slice 1 by reverting its commit; Card Search loader, search ranking, quota, and existing result behavior remain untouched and the example panel/link disappear.
- Rollback Slice 2 by reverting its commit; the old Deck Check placeholder returns and showcase falls back to its prior inline sample deck. Shared `SAMPLE_DECK` extraction is reversible and does not affect runtime data.
- Stop and route back to `write-plan` / the human if:
  - the Card Search example URL requires a loader, parser, embedding, or quota change;
  - the facet-only `fn=gust` query triggers paid work or a route contract change;
  - the showcase sample deck cannot be shared without changing showcase output or its test;
  - the Deck Check example requires a new action, schema, persistence, or raw control not covered by existing primitives;
  - the existing targeted tests or root checks fail for reasons outside the two slices;
  - the standard sample deck stops parsing or its verified registry facts differ from the fixture above.

## Open gaps

None. The approved plan covers both slices, the four human decisions, and the static-snapshot risk with the ticket follow-up. No behavior or scope decision remains for implementation.
