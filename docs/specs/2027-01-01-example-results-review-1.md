---
title: Show labeled example results on Card Search and Deck Check
status: active
date: 2027-01-01
Supersedes: docs/specs/2027-01-01-example-results.md
---

# Show labeled example results on Card Search and Deck Check

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/632
- Plan: `docs/plans/2027-01-01-example-results.md` (status: active; approved by Chris on 2027-01-01)
- Review: `docs/reports/review-change-632-round-1.report.json` (outcome partial / revise, confidence 88, accepted finding F1 as fix)
- Glossary and ADRs: None. No new domain term or architecture decision.
- Review-fix scope: F1 is a test-assertion conformance gap only. It does not change product behavior, code, scope, or data shapes; it adds assertions and an action spy to the existing Deck Check initial render test.

## Inherited requirements

All original spec sections in `docs/specs/2027-01-01-example-results.md` remain required and unchanged, including Source, Change summary, Code touchpoints, Data and interface shapes, Test cases 1-4 and 6-11, Verification commands, Docs and generated updates, Rollback and stop points, and Open gaps, except for the Test case 5 update below. No implementation code file changes are expected; only the Deck Check render test file changes.

## Change summary

Strengthen Deck Check initial render coverage for accepted review finding F1: assert the representative example rows include their set codes and regulation marks (Dreepy `TWM 128` with `H`, Boss's Orders `MEG 114` with `I`, Basic Psychic Energy `SVE 5` with no mark), and assert that the stub action is not called during initial render.

## Code touchpoints

- **Modify `apps/web/app/features/deck-check/deck-check-render.test.tsx` only.**
  - In the initial-state test (`renders the labeled sample preview and hidden sample deck before a check`), create a spy with `const action = vi.fn(DEFAULT_ACTION);` and pass it to `renderRoute(action)`.
  - Assert the three set-code lines are rendered: `TWM 128`, `MEG 114`, and `SVE 5`.
  - Assert the regulation marks on the appropriate rows: `H` on the Dreepy row and `I` on the Boss's Orders row, while the Basic Psychic Energy row has neither `H` nor `I` mark. Use row-scoped queries (for example, locate the name text's row container and use `within(row)`), not a broad global regex that could match unrelated copy.
  - Assert `expect(action).not.toHaveBeenCalled()` after initial render, proving no action request is triggered on load.
  - Add `vi` to the Vitest import and `within` to the Testing Library import as needed. Keep all existing assertions and other tests unchanged.
- No changes to DeckCheckExample, DeckCheckResults, the route, the sample deck, Card Search, or any other file.

## Data and interface shapes

No changes. The test uses the existing `DEFAULT_ACTION` stub and the existing rendered example rows. `SAMPLE_DECK.body` and hidden `Input type="hidden"` assertions remain unchanged.

## Test cases

1-4. Inherited unchanged from `docs/specs/2027-01-01-example-results.md` (Card Search initial example, active query/filter hiding, blank loader no query, content E2E click-through).

5. **Initial state shows the labeled sample preview, set codes/marks, and hidden deck field with no action call** (`apps/web/app/features/deck-check/deck-check-render.test.tsx`).
   - Keep all existing assertions from the original test case 5 (heading, badge, disclaimer, summary, rows, button, hidden input value).
   - Add assertions for `TWM 128`, `MEG 114`, and `SVE 5`; assert `H` and `I` regulation marks on the Dreepy and Boss's Orders rows and neither mark on the Basic Psychic Energy row.
   - Spy on the stub action (`const action = vi.fn(DEFAULT_ACTION); renderRoute(action);`) and assert `expect(action).not.toHaveBeenCalled()` after initial render.
   - This is a regression-guard test, not a red-before-green behavior change: the implementation already renders the values, so adding these assertions alone would pass. It would fail if the static preview set codes/marks or no-initial-action behavior regressed.

6-11. Inherited unchanged from `docs/specs/2027-01-01-example-results.md` (example submission pending/success, error path, action accepts shared sample deck with 19 getCard calls, showcase 60-card parse test, Deck Check content E2E, existing behavior remains green).

## Verification commands

Run from the ticket worktree `feat/632-example-results` after implementing the test-only change:

- `pnpm --filter web exec vitest run app/features/deck-check/deck-check-render.test.tsx`
  - Expected: 3 tests pass with the new set-code, regulation-mark, and no-action-call assertions.
- `pnpm --filter web exec vitest run app/features/card-search/card-search-render.test.tsx app/features/card-search/card-search-layout.test.tsx app/features/card-search/card-search-route.test.ts app/features/deck-check/deck-check-route.test.ts app/features/deck-check/deck-check-render.test.tsx app/features/showcase/demo-artifacts.test.ts`
  - Expected: all 6 files / 41 tests pass (same suite count as before; assertions strengthened).
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `git diff --check`
  - Expected: every command exits 0, no code behavior changes, no type assertions, no raw controls, and no unintended files changed.
- Content E2E command remains conditional as in the original spec: `pnpm --filter web exec playwright test tests/e2e/toolbelt-deck-check.spec.ts --project=content` when local content E2E credentials and browser are available; otherwise post-merge Main CI content E2E and ticket manual QA cover it.

## Docs and generated updates

None. No glossary term, ADR, route doc, schema, migration, generated file, or release note changes. Update only the ticket review/spec records.

## Rollback and stop points

- Rollback: revert the test-only commit if needed; no runtime behavior changes.
- Stop and route back to write-plan or the human if the F1 fix appears to require production code changes, changes behavior or scope, or contradicts the approved plan/spec. Otherwise implement only the test assertion update and hand off to a fresh review round 2.

## Open gaps

None. F1 is a test-only conformance fix within approved plan and spec behavior; all original requirements remain in force.
