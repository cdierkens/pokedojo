---
title: Deck builder layout: decklist left, search right
status: active
date: 2026-12-25
---

# Deck builder layout: decklist left, search right

## Ticket

Direct ticket [#595](https://github.com/cdierkens/pokedojo/issues/595): `feat(web): move builder search right and paste into decklist panel` (P2, S, Main board, In progress).

Problem: the Workshop deck builder places card search in the wide left column and the decklist in a fixed-width right column. Paste TCG Live list sits below search instead of with the other decklist action, Copy list.

Intended outcome: on desktop the decklist sits on the left and search sits on the right in a 50/50 split. The decklist panel header owns Copy list and Paste TCG Live list, including when the deck is empty and in the mobile Decklist dialog. Existing search, paste, save, and copy behavior stays unchanged.

Done criteria:

- Build tab uses `lg:grid-cols-2` with decklist first and sticky on the left; below `lg`, search remains the visible main content and decklist stays in the mobile dialog.
- `BuilderDecklist` renders its Panel header even for an empty deck, with Copy list disabled and Paste TCG Live list enabled; empty state copy mentions search by name, set, or number and pasting.
- No standalone Paste button remains in the search column.
- Component, route, and Workshop E2E tests pass; lint, typecheck, and test pass; browser smoke covers 1024px, wider desktop, and mobile.

Worktree: branch `feat/deck-builder-layout`, path `.worktrees/feat-deck-builder-layout`. Discovery: none (direct ticket from the 2026-12-25 brainstorming session).

## Scope and non-goals

In scope:

- Swap the desktop Build tab columns so the decklist is left and search is right in an equal two-column grid.
- Make `BuilderDecklist` render its Panel and header for empty and non-empty decklists.
- Add an `onPaste` callback prop so the header's Paste TCG Live list button opens the existing paste dialog.
- Disable Copy list at zero cards while keeping the existing copy, copied, and error behavior for non-empty lists.
- Close the mobile Decklist dialog before opening the paste dialog.
- Update the empty-state copy to match name/set/number search and paste availability.
- Update component, route, and E2E coverage and docs index metadata.

Non-goals:

- Search matching, autocomplete, paging, filters, API routes, or analytics behavior.
- Paste validation, dirty-draft replacement confirmation, save flow, clipboard helper, or fallback paste editor behavior.
- Mobile bottom bar structure or page header layout.
- New UI primitives, stories, or design tokens.
- Reopening or modifying the accepted deck-builder or search specs beyond linking the new spec from `docs/INDEX.md`.

## Behavior and systems model

Actors: Workshop deck builder user on desktop (`lg` and wider) or mobile (below `lg`).

Desktop layout:

- Build tab renders a two-column grid with the decklist column first in DOM order and the search column second.
- The decklist column is sticky and remains visible at `lg` widths; the search column holds `BuilderSearchPanel` and the existing add-failure notice.
- The standalone Paste TCG Live list button below search is removed.
- Below `lg`, the desktop decklist column remains hidden and search remains the main visible content.

Decklist panel states:

- Empty deck: Panel and header render. Copy list is disabled. Paste TCG Live list is enabled. The empty state renders inside the panel with description "Search for a card by name, set, or number to add it, or paste a TCG Live list."
- Non-empty deck: Panel and header render with the same actions. Copy list behaves as today (copying, copied status, clipboard error Callout). Rows and count/remove controls behave as today.
- Narrow/mobile header: the header wraps (`flex flex-wrap`) with title on one line and actions wrapping beneath when needed; both action buttons remain fully visible, legible, and clickable at a 390px viewport without horizontal overflow or clipping.
- Paste button: always enabled. Clicking it invokes the route's paste trigger. Desktop opens `PasteDecklistDialog` directly. Mobile closes the `Decklist` dialog first and then opens `PasteDecklistDialog`, preventing stacked modals.
- After a valid paste on mobile, the user returns to the Build tab; `View deck` shows the updated decklist.

Failure and recovery paths:

- Copy failure still renders the existing Couldn't copy decklist Callout.
- Paste parse errors still render inside `PasteDecklistDialog`; dirty replacement confirmation is unchanged.
- No new async operations or error types are introduced.

## Approach and tradeoffs

Chosen approach: compose the existing route layout and `BuilderDecklist` in place. Keep `BuilderDecklist` as the single owner of the decklist header, add a required `onPaste: () => void` prop, move the empty state inside the Panel, and reorder the route's grid so decklist comes first under `lg:grid-cols-2`.

Tradeoffs:

- A true 50/50 split gives the decklist more space and shrinks search from roughly 648px to about 540px at the max container width. Search still fits at a 1024px viewport (about 476px per column), but must be checked in browser.
- Keeping one Paste location inside the decklist header means mobile users starting from a paste tap `View deck` first. This is accepted to keep one predictable control location.
- Copy list remains visible but disabled at zero cards so the header action row stays consistent and Paste stays discoverable inside the empty panel.

## Decisions

- Human decision: decklist moves to the left and search moves to the right.
- Human decision: desktop columns split 50/50 at `lg`.
- Human decision: the decklist panel always renders its header, including when empty; Copy list is disabled at zero cards and Paste TCG Live list is enabled. That same header is the only Paste entry point on mobile, inside the Decklist dialog.
- Agent decision (routine): mobile Paste closes the Decklist dialog before opening the Paste dialog to avoid stacked modals.
- Agent decision (routine): header actions render left to right as Copy list, then Paste TCG Live list, both using existing outline Buttons; the header and action row use flex-wrap so actions move below the title inside the narrow mobile dialog instead of overflowing.
- Agent decision (routine): preserve the existing `{!mobileDeckOpen ? desktopColumn : null}` guard so only one `BuilderDecklist` instance is mounted at a time.
- Agent decision (routine): empty-state description updates to "Search for a card by name, set, or number to add it, or paste a TCG Live list." because Function free-text search was removed and Paste now lives in the panel.
- Agent decision (routine): no shared primitive is added; existing Panel, Button, Dialog, EmptyState, Textarea, and Field remain in use.

## Rejected alternatives

- Keep the decklist at `27rem` on the left and give the rest to search: rejected by the human in favor of an equal split.
- Keep Paste below search or add a second Paste shortcut for mobile/empty decks: rejected in favor of one header entry point.
- Render the paste textarea inline inside the decklist panel: rejected because existing validation, errors, and dirty-replacement confirmation already live in `PasteDecklistDialog`.
- Leave the desktop decklist mounted visibly in the mobile flow: rejected because existing mobile uses the bottom `View deck` bar and Decklist dialog.
- Add a new shared decklist header primitive: unnecessary because this is one feature-specific composition of existing primitives.

## Repo facts

- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx:692-752` currently renders `lg:grid-cols-[minmax(0,1fr)_27rem]`, search and the standalone Paste button in the first column, and `BuilderDecklist` in a hidden-at-mobile sticky second column; the mobile Decklist dialog renders a second `BuilderDecklist`.
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx:315-317` owns `pasteOpen` and `mobileDeckOpen`; `PasteDecklistDialog` is mounted at the route bottom (`~:903-921`).
- `apps/web/app/features/workshop/builder/BuilderDecklist.tsx:54-72` currently early-returns `EmptyState` before the `Panel` and header, so an empty deck has no Header actions; Copy list action is inline in this component.
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx:716-724` currently wraps the desktop `BuilderDecklist` in `{!mobileDeckOpen ? (...) : null}`, so the desktop instance unmounts while the mobile dialog is open; the plan preserves this guard, leaving one mounted `BuilderDecklist` at a time.
- `apps/web/app/features/workshop/builder/CopyListButton.tsx` serves the paste-editor fallback and is separate from `BuilderDecklist`; no change needed there.
- `apps/web/app/features/workshop/builder/PasteDecklistDialog.tsx` owns paste text, parse errors, and Use this list action; route owns dirty replacement confirmation via `pendingPasteText`.
- `packages/ui/src/components/Panel.tsx` wraps a tokenized raised panel; `Button`, `Dialog`, `EmptyState`, `Textarea`, and `Field` are exported from `packages/ui/src/index.ts`.
- `apps/web/app/features/workshop/builder/builder-components.test.tsx:188-258` covers `BuilderDecklist`; `apps/web/app/features/workshop/workshop-deck-route-component.test.tsx:130-250` covers route paste and mobile deck dialog; `apps/web/tests/e2e/workshop.spec.ts` covers builder search, paste, and mobile deck sheet.
- Baseline on fresh `origin/main` at `fd231270`: targeted Web tests for `builder-components.test.tsx` and `workshop-deck-route-component.test.tsx` pass 53/53. CI run 51845346192 passed on this commit.
- Existing docs index `docs/INDEX.md:62` links Deck Builder specs, and `docs/agents/ui-guidelines.md` documents the reused primitives.

## Planning lenses

- **Lenses:** UI. Trigger: `apps/web/app/features/workshop/builder/BuilderDecklist.tsx`, `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`, layout classes, empty state, panel actions, mobile dialog wiring.
- **Reused pieces:** `Panel`, `Button`, `EmptyState`, `Dialog`, `Textarea`, `Field` from `packages/ui`; `BuilderDecklist` and `PasteDecklistDialog` in `apps/web/app/features/workshop/builder`; existing clipboard helper and route dialogs. No new primitive or Storybook story.
- **Missing shared pieces:** None. Empty/error/loading states stay owned by existing components; no async loading changes.

## Slices

### Slice 1: Decklist left, search right, paste in decklist header

- **Value:** Desktop users get a balanced decklist-first layout and find Copy/Paste actions together; empty and mobile decks keep Paste reachable inside the decklist panel.
- **Scope:** `BuilderDecklist.tsx`, `toolbelt.workshop.$deckId._index.tsx`, their tests, `apps/web/tests/e2e/workshop.spec.ts`, and `docs/INDEX.md`.
- **Behavior and failure paths:** Always render Panel/header with wrapping header/action rows; Copy list disabled at zero entries; Paste TCG Live list calls `onPaste`; empty state inside panel with updated copy; desktop grid `lg:grid-cols-2` with decklist first/sticky left and search right; preserve the `!mobileDeckOpen` unmount guard; remove standalone Paste button; mobile Paste closes decklist dialog before opening paste dialog; existing copy and paste dialogs unchanged.
- **Acceptance criteria:**
  - Desktop `lg` layout places the decklist column before search with equal widths and sticky decklist classes; below `lg`, decklist column is hidden and search remains visible in the main Build view.
  - `BuilderDecklist` always renders its Panel heading and header actions for empty and non-empty decklists; Copy list is disabled when empty and enabled when non-empty; Paste TCG Live list is enabled and invokes `onPaste`.
  - At a 390px viewport inside the mobile Decklist dialog, the header wraps without horizontal overflow; Decklist title, Copy list, and Paste TCG Live list remain fully visible, legible, and clickable, with actions wrapping beneath the title if needed.
  - Empty state copy is "Search for a card by name, set, or number to add it, or paste a TCG Live list."
  - Desktop Paste opens the paste dialog directly. Mobile Paste closes the Decklist dialog before opening the paste dialog; the `!mobileDeckOpen` guard keeps only one `BuilderDecklist` mounted at a time.
  - Existing copy, add/remove, paste validation, and dirty replacement tests remain green with updated selectors/scoping.
- **Verification:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm --filter web test -- app/features/workshop/builder/builder-components.test.tsx app/features/workshop/workshop-deck-route-component.test.tsx`, `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop tests/e2e/workshop.spec.ts --workers=1`, plus browser smoke at 1024px, desktop width, and 390px mobile viewport.
- **Docs updates:** Add the new spec link to `docs/INDEX.md` when implemented (INDEX indexes specs only; the plan stays linked from ticket #595 and the spec). Do not rewrite historical accepted specs. No ADR, glossary, or Storybook changes.
- **Depends on:** None.
- **Rollback or stop:** Single UI-only commit; revert commit restores previous layout. Stop and return to planning if 50/50 columns overflow or decklist controls wrap at 1024px, or if mobile dialog stacking cannot be avoided with existing Dialog behavior.

## Risks and stop points

- 50/50 width could crowd the search field or decklist controls near `lg`; verify in browser at 1024px and wider before claiming done.
- The new two-button header could crowd or clip inside the 390px mobile Decklist dialog; verify the wrapped header in browser smoke and stop if either action is clipped or unreachable.
- The route unmounts the desktop `BuilderDecklist` while `mobileDeckOpen` is true; keep that guard and assert mobile interactions within the Decklist dialog so tests target the mounted instance.
- Copy list is disabled for a new empty deck; confirm disabled styling and no copy action runs.
- Mobile Paste must not leave the Decklist dialog open behind the Paste dialog.
- No rollback complexity: revert the UI commit; no schema, API, storage, or flag changes.

## Open questions

None.
