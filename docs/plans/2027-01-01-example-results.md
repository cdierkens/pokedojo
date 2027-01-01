---
title: Show labeled example results on Card Search and Deck Check
status: active
date: 2027-01-01
---

# Show labeled example results on Card Search and Deck Check

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/632
- Worktree branch: `feat/632-example-results`
- Worktree path: `.worktrees/feat-632-example-results`
- Problem: `/toolbelt/card-search` and `/toolbelt/deck-check` land empty until a visitor invents a query or pastes a deck. Card Search returns empty results when no query or facet exists and shows examples only in the input placeholder. Deck Check puts a sample in the textarea placeholder and otherwise says to paste a deck export. Comparable free tools show sample output before commitment.
- Intended outcome: first-time visitors see a clearly labeled example result on both pages before entering a query or deck, with one-click actions that run real deterministic examples without paid LLM work. The examples stay valid and understandable across Standard rotations.
- Done criteria: both pages show labeled example output before input; the example actions work with keyboard and screen readers; component or route tests cover the initial state and example interaction; no Gemini or Vertex work runs on page load; the sample deck stays compatible with the current Standard format and parser.

## Scope and non-goals

In scope:

- Add a static labeled example result panel to `/toolbelt/card-search` before a query or filter is active, with a one-click link that opens a deterministic Standard `gust` function-facet search.
- Add a static labeled example result panel to `/toolbelt/deck-check` before a deck is submitted, with a one-click form action that submits the shared sample deck through the existing Deck Check action.
- Reuse verified card and deck facts from the registry; reuse existing UI primitives and result markup.
- Share the Dragapult Dusknoir 60-card sample deck between Deck Check and `/showcase` so there is one maintained copy.
- Add render, route/component, and E2E coverage for the initial example state and the example actions.

Non-goals:

- No changes to the Card Function Search ranking, parser, quota, or loader response contract.
- No changes to Deck Check parsing, legality resolution, action response shape, or Firestore reads beyond the normal example submission.
- No backend work on initial page load. The static previews render from local constants; they do not call Firestore, Gemini, or Vertex.
- No new UI primitive, no new analytics event, no new route, no new database schema, and no data migration.
- No new glossary term or ADR. These decisions are reversible UI behavior and are recorded in this plan.
- No content links from the examples into Academy or Articles, and no automatic retry or persistence of example choices.

## Behavior and systems model

Actors and triggers:

- A first-time visitor opens `/toolbelt/card-search` with no query text and no active facets. The route renders its normal form, then a labeled example result panel in the results area instead of an empty list.
- The Card Search example preview is static component data: Boss's Orders from Mega Evolution (`me01-114`), its `gust` function entry, and its play rate. It is rendered with the existing card-result primitives (`CardFace`, `Badge`, semantic text tokens).
- The Card Search example action is a `ButtonLink` to `/toolbelt/card-search?fn=gust&ruleset=standard`. The existing loader runs the facet-only search, returns real Standard results, and the page displays the normal result count, active Gust filter chip, and result list. The example panel disappears once `hasQuery` is true.
- A first-time visitor opens `/toolbelt/deck-check` with no submitted result and no error. The route renders the existing input form and a labeled example result panel in the right-hand results area instead of the current empty placeholder.
- The Deck Check example preview shows the verified result summary for the shared Dragapult Dusknoir sample deck (`60 cards`, `60 legal`, `This deck is Standard-legal!`) and a few representative card rows from that result. It is labeled as sample data.
- The Deck Check example action is a second `Form method="post"` with an `Input type="hidden"` from `@pokedojo/ui` for the `decklist` field containing the shared sample deck and a `Button` labeled `Check this sample deck`. Submission goes through the existing `action`: parse, resolve each card through `CardRepository`, and return the normal result. On success the example panel is replaced by the full live result panel; on error the existing error `Callout` replaces it.

States and transitions:

- Card Search initial state (`hasQuery === false`, not searching): form plus labeled static example preview. Clicking the example link navigates to the real facet query; the loader returns results (no parser or embed call because the query text is empty). A later user query hides the example and follows the existing result, empty, loading, or 429 paths.
- Deck Check initial state (`!result && !error`): input form plus labeled static example preview and action button. Submitting the sample deck sets `navigation.state === "submitting"`; the button shows the pending spinner and is disabled. Action success replaces the example with the live summary and section rows. Action error replaces the example with the existing critical `Callout`. An empty or malformed manual submission keeps the existing error behavior.
- Both panels are informational only and do not change URL state until the visitor chooses the action.

Failure and recovery paths:

- If the example temporary card or deck snapshot becomes stale after a Standard rotation, the action still runs normally and shows current live results; the static preview needs a content refresh. The ticket follow-up checkbox tracks revisiting examples after a rotation, and tests pin the sample deck's parse shape.
- If the Card Search facet-only example link ever caused an LLM parse or quota charge, that would violate the constraint. The contract is pinned by the existing blank-search loader behavior and by the URL containing only `fn=gust&ruleset=standard` with no `q`.
- If the sample deck no longer parses or resolves, Deck Check still reports its normal inline error and the example action does not crash. A unit test parses the shared sample deck to 60 cards; verification checks it against the current registry.
- If Firestore is unavailable during the example submission, the existing route error boundary handles the failure as it does for any Deck Check request.

System boundaries:

- `apps/web` route components and feature modules own the static example content and rendering. No external API calls run during initial render.
- Card Search continues to read through its existing loader and `CardFunctionSearch`; the example link uses the existing facet query contract and URL codec.
- Deck Check continues to submit through its existing action and `CardRepository` layer; the example adds a second form without changing the action contract.

## Approach and tradeoffs

Chosen approach: render a labeled static example result in each page's results area on initial load, and pair it with a one-click action that runs a real deterministic example through the existing page contract: a facet-only Card Search URL and a sample-deck Deck Check POST.

Why it fits:

- It shows the actual output shape before input and still gives visitors a real "try it" result, without adding Firestore reads, Gemini, or Vertex calls to initial page load.
- Card Search already supports function-facet-only searches with zero parser and embedding work. Choosing `fn=gust&ruleset=standard` reuses an existing E2E path and demonstrates the card-function classifier, the tool's differentiator.
- Deck Check already has a verified 60-card Standard sample in the showcase artifacts. Reusing it preserves one source of truth and lets the preview and action refer to the same deck.
- Existing primitives cover the panel, badge, buttons, card face, summary, and rows. No new shared primitive is required.
- Static previews keep the page fast and predictable. The live result appears only after a visitor chooses the action.

Tradeoffs and risks:

- A static preview can drift from live data after Standard rotates. The preview is explicitly labeled sample data, uses verified facts at implementation time, and has a follow-up to revisit after a rotation.
- Card Search's example action uses a `ButtonLink` anchor, so it performs a normal browser navigation rather than an in-route client transition. This matches the existing homepage CTA pattern and avoids click-handler state; the page's own loader still provides the normal result state after navigation.
- The Deck Check example preview starts a real action with about 22 card lookups when clicked. That cost happens only on an explicit user click and matches a normal deck check. Component tests stay offline; E2E covers the real path if the seeded environment is available.
- Showing a compact subset of sample rows, rather than every row of the 60-card deck, keeps the initial panel readable while still matching the live result shape. The action reveals the full result.

Rejected alternatives:

- **Run the live example on initial page load.** This would add Firestore reads to every first visit and could shift the preview under the visitor; Card Search could also accidentally invite parser work. Static preview plus an explicit action keeps page load free of backend work.
- **Use only a one-click button with no preview.** The ticket asks visitors to see example output before input; a button alone does not show the output shape.
- **Use a free-text Card Search example such as "gust cards in Standard".** Free text triggers the Gemini parser and paid embedding path unless materialized. Use a `fn` facet directly so the example is deterministic and free.
- **Duplicate the Dragapult sample deck in the Deck Check route.** The sample already exists in showcase artifacts; duplicating it would drift. Extract and share one constant.
- **Show the full 22-row sample result in the initial preview.** A compact summary plus representative rows shows the shape without pushing the form off screen.
- **Add a new `ExamplePanel` primitive in `packages/ui`.** Existing `Panel`, `Badge`, `Button`, and `ButtonLink` compose cleanly; a one-off example panel does not justify a new shared primitive.
- **Add an analytics event now.** The ticket follow-up can use feedback or existing signals; new event names and payloads are out of scope.
- **Require the visitor to click the example to prefill only.** The chosen action submits or navigates immediately, so one click produces the real output and no second action is needed.

## Decisions

Human decisions (settled with Chris on 2027-01-01):

- **Initial preview and action:** render a clearly labeled static example preview on page load in each results area, plus a one-click action that runs the real deterministic example (Card Search facet link; Deck Check sample deck submit). No backend call on initial page load.
- **Card Search example:** use the Standard `gust` function facet (`/toolbelt/card-search?fn=gust&ruleset=standard`), preview Boss's Orders as the example result, and label the action `See gust cards in Standard`.
- **Deck Check example:** reuse the showcase Dragapult Dusknoir 60-card list as the single shared sample deck, preview its verified summary and representative rows, and label the action `Check this sample deck` to auto-submit it.
- **Placement and labeling:** put the example in each page's results area (below the Card Search form, in the right-hand Deck Check results panel) in a distinct bordered panel with an `Example` badge and `Sample data, not a live result` copy, replacing the current blank or placeholder state.

Agent decisions (routine, reversible, or required by existing conventions):

- **Static preview content:** Card Search previews Boss's Orders using the verified `me01-114` card face and its `gust → opponent-pokemon` / `Supporter` entry with its current ~91% play rate snapshot. Deck Check previews the verified summary (`60 cards`, `60 legal`, Standard-legal) and representative rows (Dreepy `TWM 128`, Dragapult ex `TWM 130`, Boss's Orders `MEG 114`, Basic Psychic Energy `SVE 5` or a compact subset with one row from each section). Exact static row selection stays in one feature module so it is easy to refresh after a rotation.
- **Shared sample deck module:** move the Dragapult Dusknoir body into a shared `apps/web/app/features/toolbelt/sample-deck.ts` module and have both showcase artifacts and Deck Check import it. Keep the existing showcase parse test in `apps/web/app/features/showcase/demo-artifacts.test.ts` as the single 60-card parse test; no duplicate sample-deck test file.
- **Reuse existing result visuals:** use existing `Panel`, `Badge`, `ButtonLink`, `Button`, `CardFace`, `Callout`, and result row styles; no new UI primitive. Extract shared result subcomponents inside the feature if needed to avoid duplicating row markup.
- **Accessibility:** label each example region with a heading or `aria-labelledby`, keep the visible copy distinct from live results, use real `ButtonLink`/`Button` controls, and preserve keyboard focus and pending states.
- **No analytics event:** keep the example interaction untracked in this ticket; the follow-up checkbox can use existing feedback.
- **No docs or domain term changes:** no new GLOSSARY term, no ADR, and no route or schema documentation change. Update ticket checklists through the normal stage flow.

## Repo facts

- Card Search loader returns an empty result before any search when `q === ""` and there are no facets (`apps/web/app/routes/toolbelt.card-search.tsx:38-48`), and the component renders results only when `hasQuery` is true (`:366-438`). The current example copy lives only in the input placeholder (`:265`). There is no initial results-area content.
- Card Search facet-only queries with empty text do not call the parser or embeddings: `CardFunctionSearchLive` only calls `cachedParse` when `text !== "" && !materialized` (`packages/db/src/queries/card-function-search-live.ts:223-229`), and `cachedEmbed` only runs when `freeText !== ""` (`:260`). The quota charge happens inside those cached helpers (`:187-220`).
- Card Search route tests already cover facet queries and the blank-search no-query path (`apps/web/app/features/card-search/card-search-route.test.ts:160-200`), and the render tests currently assert there is no status or empty state before a query (`card-search-render.test.tsx:108-119`). E2E already visits the same `fn=gust&ruleset=standard` URL and expects Boss's Orders (`apps/web/tests/e2e/toolbelt-card-search.spec.ts`).
- Deck Check action parses the posted `decklist`, resolves each unique card through `CardRepository`, and returns `{ cards, parsed, summary }` (`apps/web/app/routes/toolbelt.deck-check.tsx:77-165`). The initial empty panel is at `:301-305`; the textarea sample placeholder is at `:200`; live result rendering is at `:255-299`.
- The showcase Dragapult Dusknoir sample deck lives at `apps/web/app/features/showcase/demo-artifacts.ts:210-241` and is already parsed to 60 cards in `apps/web/app/features/showcase/demo-artifacts.test.ts:27-34`.
- Live verification on 2027-01-01: POSTing that sample deck to the dev Deck Check endpoint returned a 200 page with `60 cards`, `60 legal`, `This deck is Standard-legal!`. `pnpm ops cards "Boss's Orders" --json` confirms `me01-114` (Mega Evolution, Supporter, Reg I, effect text, image URL). A live production `fn=gust` search shows Boss's Orders first with `★ gust → opponent-pokemon (Supporter)` and `in ~91% of decks`.
- Existing UI primitives: `Panel` (`packages/ui/src/components/Panel.tsx`), `Badge` (`Badge.tsx`), `Button` and `ButtonLink` (`Button.tsx`), `CardFace` (`CardFace.tsx`), `Callout` (`Callout.tsx`), `EmptyState` (`EmptyState.tsx`). Existing route patterns include `Form method="post"`, `Link`, and `ButtonLink` anchors.
- `docs/agents/ui-guidelines.md` requires primitive-first controls, semantic tokens only, visible pending states, and empty/error states. The new Deck Check hidden `decklist` field uses the existing `Input` primitive from `@pokedojo/ui` with `type="hidden"` (`packages/ui/src/components/Input.tsx`), matching the existing usage at `apps/web/app/features/tracker-sync/TrackerConnectPage.tsx:69`. No new raw controls are introduced. The existing raw hidden input at `apps/web/app/routes/toolbelt.card-search.tsx:256` is pre-existing code and is not the pattern for new work.
- Local baseline on worktree `feat/632-example-results` at `origin/main` `f1c4ff4`: `pnpm install --frozen-lockfile` passed; targeted web tests for card-search render/route/layout and deck-check route passed 4 files, 30 tests.
- Source artifact: `docs/discoveries/2026-12-30-post-public-next-work.md` (selected candidate 4), with report `docs/reports/discover-2026-12-30-post-public-next-work.report.json` and passing challenge `docs/reports/challenge-artifact-discovery-2026-12-30-post-public-next-work-round-3.report.json` (pass/proceed, confidence 88, no missing audits).

## Planning lenses

- **Lenses:** UI (triggers: result panels, badges, buttons/links, card face, empty-state replacement, responsive layout, semantic tokens, loading/pending states) and API (triggers: Card Search route query URL/action contract and Deck Check route action/Form contract; no schema or backend data change).
- **Reused pieces:**
  - UI: `Panel`, `Badge`, `Button`, `ButtonLink`, `CardFace`, `Callout`, `Input` (for the hidden sample-deck field, matching `TrackerConnectPage.tsx:69`), and existing result-list/summary markup in `toolbelt.card-search.tsx` and `toolbelt.deck-check.tsx`. Reuse `Button`'s `isLoading` for Deck Check submission and `ButtonLink` for Card Search navigation. The `Example` badge and `Sample data, not a live result` copy are new text from the recorded human decision, composed with existing `Badge` and `Panel` styling and semantic tokens; there is no existing non-live label pattern to reuse.
  - API: Card Search's existing facet-only URL contract (`searchUrl`/`parseFacetParams`, `fn=gust&ruleset=standard`) and loader behavior; Deck Check's existing action contract (`decklist` FormData field, `parseDecklist`, `CardRepository`, `summary` response). No compatibility or migration impact because neither contract changes.
- **Missing shared pieces:**
  - UI: two small feature components and static content modules in `apps/web/app/features/card-search/` and `apps/web/app/features/deck-check/`, plus `apps/web/app/features/toolbelt/sample-deck.ts`. They land in their respective slices with component/render tests and E2E coverage. No new `packages/ui` primitive.
  - API: none. `Missing: none`.

## Slices

### Slice 1: Card Search labeled example and deterministic gust action

- **Value:** A first-time visitor sees what Card Search returns before typing, and one click opens a real Standard gust search without paying for an LLM parse.
- **Scope:**
  - Add static Card Search example content and presentation under `apps/web/app/features/card-search/` (verified Boss's Orders result, `gust` action URL, example panel composition).
  - Render the example panel in `apps/web/app/routes/toolbelt.card-search.tsx` when there is no active query or filter; hide it once `hasQuery` is true or results/empty states apply.
  - Label the panel `Example` / `Sample data, not a live result`, include the action link `See gust cards in Standard`, and make the preview visually distinct from live result cards.
  - Update `card-search-render.test.tsx` (initial state and example hidden on query) and `tests/e2e/toolbelt-card-search.spec.ts` (initial preview and click-through to the deterministic result).
- **Behavior and failure paths:** Initial state renders static preview with no loader search call. Clicking the action performs a normal facet-only navigation and the existing loader returns real results; no `q`, parser, or embed call occurs. If the user has a query or filter, the example is not shown. Loading, empty, and 429 states keep existing behavior.
- **Acceptance criteria:** `/toolbelt/card-search` initial HTML shows a labeled example result and action link with `href="/toolbelt/card-search?fn=gust&ruleset=standard"`; no `q` parameter is present; the preview includes Boss's Orders and its `gust` function badge; the example disappears after a query/filter; component tests cover initial and query states; E2E clicking the link reaches the live result; blank loader test still proves no search call on initial load.
- **Verification:** `pnpm --filter web exec vitest run app/features/card-search/card-search-render.test.tsx app/features/card-search/card-search-layout.test.tsx app/features/card-search/card-search-route.test.ts`; targeted Playwright `toolbelt-card-search.spec.ts` if local test environment is available; root `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Docs updates:** None. No route or schema docs change; ticket QA checklist records the result.
- **Depends on:** none.
- **Rollback or stop:** Revert the slice commit to remove the preview and link; Card Search loader and result behavior remain unchanged. Stop if the example link requires a loader change or causes any search call on initial render.

### Slice 2: Deck Check labeled sample result and one-click sample check

- **Value:** A first-time visitor sees the Deck Check output shape before pasting a deck, and one click checks the shared Standard sample deck through the real action.
- **Scope:**
  - Extract the Dragapult Dusknoir body into `apps/web/app/features/toolbelt/sample-deck.ts` (with its name/note), and have `apps/web/app/features/showcase/demo-artifacts.ts` import it so showcase still exposes the same artifact.
  - Add static Deck Check preview content and presentation under `apps/web/app/features/deck-check/` using the verified summary and representative rows; extract shared summary/row rendering from `toolbelt.deck-check.tsx` if that avoids duplication.
  - Replace the empty placeholder in `toolbelt.deck-check.tsx` with the labeled example panel and a second `Form method="post"` containing `Input type="hidden"` from `@pokedojo/ui` for the shared sample deck `decklist` field and a `Button` labeled `Check this sample deck`.
  - Ensure the example action uses the existing action contract, shows pending state, hides on result/error, and keeps the live result rendering unchanged.
  - Add `deck-check-render.test.tsx` for initial preview and example submission; extend `deck-check-route.test.ts` to accept the shared sample deck; keep the existing 60-card parse test in `demo-artifacts.test.ts` (no duplicate sample-deck test file); add an E2E test for the labeled preview and clicking the sample action in `tests/e2e/toolbelt-deck-check.spec.ts`.
- **Behavior and failure paths:** Initial render shows static sample preview, no Firestore read. Clicking `Check this sample deck` posts the hidden sample deck; pending state shows on the button and the result replaces the example when the action succeeds. A normal parse/error path shows the existing critical Callout; the sample deck remains parseable and 60 cards in tests. If the deck drifts after a Standard rotation, the live action shows current results and the follow-up review refreshes the preview.
- **Acceptance criteria:** `/toolbelt/deck-check` initial HTML shows a labeled example result and action button; the hidden `decklist` field uses `Input type="hidden"` from `@pokedojo/ui` and contains the shared sample deck; the sample deck parses to 60 cards with three sections; the action accepts the sample deck and returns a 60-card summary in route tests; clicking the action hides the example and shows the live result panel; no Firestore call happens on initial render; component and route tests pass; showcase artifact test still passes.
- **Verification:** `pnpm --filter web exec vitest run app/features/deck-check/deck-check-route.test.ts app/features/deck-check/deck-check-render.test.tsx app/features/showcase/demo-artifacts.test.ts`; targeted Playwright `toolbelt-deck-check.spec.ts` if local test environment is available; root `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Docs updates:** None. No new docs, glossary term, or ADR; update ticket QA checklist after live verification.
- **Depends on:** none. Slice 1 and Slice 2 touch separate route/feature areas and can land independently.
- **Rollback or stop:** Revert the slice commit to restore the earlier empty placeholder and showcase-only sample copy. Stop if sharing the sample deck would change showcase output or if the example action causes any action/contract change beyond reusing the current `decklist` FormData field.

## Risks and stop points

- Static example snapshots can drift after Standard rotations. Keep each snapshot in one module, keep the sample deck parse test, and rely on the ticket follow-up to revisit after a rotation. Stop if the implementation needs to query Firestore on initial load to keep the preview current.
- The Card Search example must stay free of paid work. Stop if the facet-only URL starts invoking `CardFunctionSearch` parser or embeddings, or if a future loader change treats the example as a free-text query. The existing blank-search loader test and URL assertion guard this.
- Sharing the showcase sample deck must not alter showcase copy or break its existing parse test. Stop if the extraction changes the rendered showcase artifact or adds a duplicate deck source.
- The Deck Check E2E example check exercises real dev Firestore with the full 60-card deck. If local/CI dev data or network makes that test flaky, keep the component and route tests as the required gate and record the live verification in manual QA rather than weakening the static preview.
- Both previews must remain clearly distinguishable from live results. Stop if the label or layout could be read as a real result; keep the visible `Example` / `Sample data, not a live result` copy and accessible region naming.
- No changes to Card Search quota headers, Deck Check errors, feature flags, or production release flow are expected. Stop and escalate if a route contract change seems necessary.

## Open questions

None.
