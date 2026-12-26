---
title: Deck builder layout: decklist left, search right
status: active
date: 2026-12-25
---

# Deck builder layout: decklist left, search right

## Source

- Ticket: [#595](https://github.com/cdierkens/pokedojo/issues/595) `feat(web): move builder search right and paste into decklist panel`
- Plan: `docs/plans/2026-12-25-deck-builder-layout.md` (active; plan check round 2 pass/proceed confidence 90)
- Glossary and ADRs: none. No new domain term or hard-to-reverse decision.

## Change summary

- `BuilderDecklist` always renders its `Panel` header, including for an empty deck. Copy list is disabled at zero cards; Paste TCG Live list is enabled and calls a new required `onPaste` prop.
- Header and action row use flex wrapping so both actions remain usable inside the narrow mobile Decklist dialog.
- Empty state moves inside the Panel with updated copy mentioning name/set/number search and pasting.
- Build tab desktop grid becomes `lg:grid-cols-2`, with the decklist column first (left, sticky) and the search column second (right). The standalone Paste row under search is removed.
- Desktop Paste opens `PasteDecklistDialog`; mobile Paste closes the Decklist dialog before opening `PasteDecklistDialog`.
- Existing `!mobileDeckOpen` desktop-instance unmount guard stays in place.

## Code touchpoints

### `apps/web/app/features/workshop/builder/BuilderDecklist.tsx`

- Add `readonly onPaste: () => void;` to `BuilderDecklistProps`.
- Destructure `onPaste` in `BuilderDecklist`.
- Compute `isEmpty = decklist.sections.every((section) => section.entries.length === 0)` and remove the early `return <EmptyState ... />` at current lines 54-56.
- Always return the existing `<Panel className="not-prose space-y-5">`.
- Header:
  - Outer row: `flex flex-wrap items-center justify-between gap-3`.
  - Keep `<h2 ...>Decklist</h2>`.
  - Actions group: `flex flex-wrap items-center gap-2`.
  - Keep the `Copied` status span inside the actions group.
  - Copy list button: add `disabled={isEmpty}` to the existing Button props; keep `isLoading`, `onClick={handleCopy}`, `size="sm"`, `type="button"`, `variant="outline"`.
  - Add `<Button onClick={onPaste} size="sm" type="button" variant="outline">Paste TCG Live list</Button>` after Copy list in the actions group.
- Keep the copy error `Callout` unchanged.
- Body: if `isEmpty`, render `<EmptyState description="Search for a card by name, set, or number to add it, or paste a TCG Live list." title="No cards yet" />` inside the Panel after the header/copy error; otherwise render the existing section/entry mapping unchanged.

### `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`

- Replace the grid at current line 692 with `<div className="grid gap-6 lg:grid-cols-2 lg:items-start">`.
- Reorder the grid children so the desktop decklist column comes first:
  - Keep the existing `{!mobileDeckOpen ? (...) : null}` guard.
  - On the desktop decklist wrapper add `data-testid="builder-decklist-column"` while keeping the existing sticky/visibility classes: `hidden overflow-y-auto rounded-lg bg-background lg:sticky lg:top-20 lg:z-10 lg:block lg:max-h-[calc(100vh-6rem)] lg:self-start`.
  - Pass `onPaste={() => setPasteOpen(true)}` to the desktop `BuilderDecklist`.
- Search column second: add `data-testid="builder-search-column"` to the existing `space-y-6` wrapper. Keep `BuilderSearchPanel` and the `builderNotice` Callout unchanged.
- Remove the standalone `<div className="flex justify-end">...Paste TCG Live list...</div>` row from the search column. Keep the `Button` import because other route controls still use it.
- Mobile Decklist dialog `BuilderDecklist`: pass `onPaste={() => { setMobileDeckOpen(false); setPasteOpen(true); }}` while keeping existing `copyText`, `decklist`, and `onChange`.
- Leave `PasteDecklistDialog` mounting, paste validation, `pendingPasteText` confirmation, save, and fallback paste editor untouched.

### `apps/web/app/features/workshop/builder/builder-components.test.tsx`

- Add `onPaste={vi.fn()}` to every existing `BuilderDecklist` render in this file.
- Add the new empty and non-empty header tests specified below.

### `apps/web/app/features/workshop/workshop-deck-route-component.test.tsx`

- Add route layout/Paste tests specified below.
- Existing paste tests continue using the single mounted Paste button; mobile dialog assertions continue scoping with `within(dialog)`.

### `apps/web/tests/e2e/workshop.spec.ts`

- Add desktop layout and mobile header/Paste browser tests specified below. Existing search/paste/mobile tests remain and continue targeting the visible Paste button.

## Data and interface shapes

- No API, loader, action, Firestore, BigQuery, analytics, or storage schema changes.
- `BuilderDecklistProps` gains exactly one required callback:
  - `readonly onPaste: () => void;`
- `isEmpty` is an internal boolean derived from existing `decklist.sections`; no new data shape.
- Existing `Decklist`, `DeckReference`, paste dialog props, and clipboard helper interfaces are unchanged.
- Layout uses existing semantic Tailwind classes and tokens. New `data-testid` attributes are test hooks on the two route column wrappers only.

## Test cases

1. **BuilderDecklist empty deck renders header actions and embedded empty state.** Render `BuilderDecklist` with `emptyDecklist`, `copyText=""`, `onChange={vi.fn()}`, and `onPaste` mock inside `MemoryRouter`. Assert heading `Decklist` is present; `Copy list` is disabled; `Paste TCG Live list` is enabled; clicking Paste calls `onPaste` once; `No cards yet` and exact description `Search for a card by name, set, or number to add it, or paste a TCG Live list.` are visible. Fails before: empty branch returns only `EmptyState` without Panel/header/actions.
2. **BuilderDecklist non-empty deck keeps Copy enabled and emits Paste.** Hoist the existing `two` fixture from the existing `emits plus, minus, and remove payloads and copies the list` test to module scope above `describe("BuilderDecklist")` (or inline the same two-card fixture in the new test) and update the existing test to reuse the hoisted fixture. Render the new non-empty header test with that fixture and `onPaste` mock. Assert `Copy list` is enabled, `Paste TCG Live list` is enabled, and clicking Paste calls `onPaste` once. Existing add/remove/copy payload test remains green and still calls `writeDecklistToClipboard` with `copyText`.
3. **Route puts the decklist before search in a two-column sticky grid and opens paste from the header.** Render the route harness. Find heading `Decklist` and search input `Search cards by name, set, or number`. Assert the decklist heading precedes the search input in document order (`compareDocumentPosition` contains `DOCUMENT_POSITION_FOLLOWING`). Assert the ancestor grid has classes `grid`, `gap-6`, `lg:grid-cols-2`, and not `lg:grid-cols-[minmax(0,1fr)_27rem]`. Assert `screen.getByTestId("builder-decklist-column")` has sticky/layout classes `hidden`, `overflow-y-auto`, `lg:sticky`, `lg:top-20`, `lg:z-10`, `lg:block`, `lg:max-h-[calc(100vh-6rem)]`, and `lg:self-start`; assert the search wrapper has `data-testid="builder-search-column"`. Assert exactly one `Paste TCG Live list` button is in the document while the mobile dialog is closed; click it and assert the paste textarea labeled `Decklist` appears. Fails before: search column is first, grid is asymmetric, the decklist wrapper lacks the test id/order, and Paste button is outside the decklist header.
4. **Mobile Paste closes the Decklist dialog before opening the paste dialog, with only one BuilderDecklist mounted.** Render the route harness; open `View deck`; get `dialog` named `Decklist`. Assert `within(dialog).getAllByRole("heading", { name: "Decklist" })` has length 2 (the Dialog title and `BuilderDecklist` panel heading; this pre-existing duplicate heading is untouched), and `within(dialog)` has enabled `Copy list` and enabled `Paste TCG Live list`. While the dialog is open, assert `screen.queryByTestId("builder-decklist-column")` is not in the document and `screen.getAllByRole("button", { name: "Paste TCG Live list" })` has length 1, proving the `!mobileDeckOpen` guard unmounts the desktop instance. Click Paste inside the dialog. Assert the `Decklist` dialog is removed and the paste dialog is open with a visible textbox labeled `Decklist` and a visible `Use this list` button. Keep the existing mobile add/remove/Done test green and extend it to assert the Paste button is inside the Decklist dialog.
5. **E2E desktop layout at 1280px and 1024px.** Create an empty guest Standard deck. Assert the Decklist heading is visible, Copy list is disabled, Paste TCG Live list is enabled, and both column testids are visible. At 1280x900 and 1024x900, assert `builder-decklist-column` x is less than `builder-search-column` x, column widths are equal within 1px, the decklist column has computed `position: sticky` (or carries `lg:sticky`, `lg:top-20`, `lg:self-start` classes), the search column's right edge is inside the viewport, and `document.documentElement.scrollWidth <= clientWidth`. Assert no standalone paste control sits inside `builder-search-column`.
6. **E2E mobile 390px header and Paste transition.** At 390x844, create an empty guest Standard deck. Assert `builder-decklist-column` is hidden, the search input is visible, and `View deck` is visible. Open the `Decklist` dialog; assert Copy list is disabled and Paste TCG Live list is enabled. Assert both header buttons have bounding boxes fully inside the 390px viewport and remain visible/unclipped; Copy list stays disabled, while only Paste TCG Live list is enabled and clickable, proving the wrapped header does not clip or hide either action. Assert `document.documentElement.scrollWidth <= clientWidth` (no horizontal document overflow). Click Paste inside the dialog; assert the Decklist dialog closes and the Paste TCG Live list dialog opens. Cancel the paste dialog and confirm the builder remains usable.

## Verification commands

Run from the ticket worktree `.worktrees/feat-deck-builder-layout`:

- `pnpm --filter web test -- app/features/workshop/builder/builder-components.test.tsx app/features/workshop/workshop-deck-route-component.test.tsx` -> both files pass with the new tests.
- `pnpm lint` -> exit 0.
- `pnpm typecheck` -> exit 0.
- `pnpm test` -> all workspace tests pass.
- `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop tests/e2e/workshop.spec.ts --workers=1` -> Workshop E2E passes, including new layout and mobile tests.
- Manual dev smoke with `pnpm --filter web dev`: open `/toolbelt/workshop`, create a guest Standard deck, verify at 1440px and 1024px that decklist is left of search with equal widths, the empty deck header shows disabled Copy list and enabled Paste TCG Live list, desktop Paste opens the dialog, and at 390px mobile `View deck` opens the dialog with both header actions visible and Paste closes the decklist dialog before opening the paste dialog.

## Docs and generated updates

- After implementation, update `docs/INDEX.md`: append `[Deck Builder Layout](specs/2026-12-25-deck-builder-layout.md)` to the Deck Workshop feature row and add a Lab specs table row `[Deck Builder Layout](specs/2026-12-25-deck-builder-layout.md) | 2026-12-25 | Implemented | Lab`. `docs/INDEX.md` indexes specs only and does not list `docs/plans/*` entries, so do not add a plan row there; keep the plan linked from ticket #595 and this spec's Source section.
- No generated files, migrations, Storybook stories, ADRs, or release notes changes.

## Rollback and stop points

- Rollback: revert the single UI commit; no data, schema, API, or flag rollback required.
- Stop and return to planning if the 50/50 layout overflows at 1024px, if the 390px mobile header clips either action after wrapping, if the mobile Decklist dialog remains open behind the Paste dialog, or if existing copy/paste/search behavior changes.

## Open gaps

None.
