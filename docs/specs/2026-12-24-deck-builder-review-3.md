---
title: Printing-aware deck builder in Workshop (review fix round 3)
status: active
date: 2026-12-24
Supersedes: docs/specs/2026-12-24-deck-builder-review-2.md
---

# Printing-aware deck builder in Workshop (review fix round 3)

## Source

- Ticket: [#125](https://github.com/cdierkens/pokedojo/issues/125)
- Plan: `docs/plans/2026-12-23-deck-builder.md` (active; round-6 pass/90)
- Prior spec: `docs/specs/2026-12-24-deck-builder-review-2.md` (active; round-2 pass/86)
- Review: `docs/reports/review-change-125-round-4.report.json` (fail/escalate; R4-F4, R4-F3, R4-F5, R4-F6)
- Human authorization 2026-12-24: narrow code-fix round for R4-F4, R4-F3, R4-F5, R4-F6; coverage gaps (R4-F1/R4-F2) tracked separately.

Everything in the prior spec stays in force except the deltas below.

## Change summary

### R4-F4 (block, fix): row actions target the exact stored printing, not canonical key

- Add indexed row helpers in `packages/logic/src/deck-builder/decklist.ts`: `PrintingRow = { sectionIndex: number; entryIndex: number }`, `decrementPrintingAt(decklist, row)`, `incrementPrintingAt(decklist, row)`, `removePrintingAt(decklist, row)`. They operate on the exact array position (cloned immutable decklist), decrement removing the entry at zero and pruning empty sections, increment respecting `copyLimitForName`/`copyCountForName`, remove deleting only that one entry and pruning empty sections. Export from `packages/logic/src/deck-builder/index.ts`.
- `BuilderDecklist` maps the unfiltered `decklist.sections` array with the original `sectionIndex` (do not use the filtered render-list index; empty sections still consume an index), then filters empty sections for rendering and maps entries with `entryIndex`. Row key is `${sectionIndex}-${entryIndex}-${setCode}-${collectorNumber}`; Minus/Plus/Trash call indexed helpers. Existing key-based helpers remain exported but BuilderDecklist no longer calls them.
- Tests (logic): decklist with `SCR:058` and `SCR:58` entries, duplicate identical raw-ref entries with different counts, and a leading empty section before the target rows; indexed decrement/increment/remove on second row changes/removes only second row, first row untouched; decrement to zero prunes the empty section; copy-limit still enforced across counts. Component test: render duplicate raw-ref rows after an empty section, click Minus/Trash on second row payload only changes second row, and row buttons remain distinct.

### R4-F3 (medium, fix): Discard during in-flight save cannot navigate or leave stale draft

- While `isSaving`, the unsaved dialog disables `Discard and continue` (Cancel stays enabled and clears `pendingContinueRef`).
- `discardAndContinue` when `isSaving` clears `pendingContinueRef`, sets `pendingTab` null, sets `pendingDiscardTab` null, resets `blocker` when blocked (so clean-save completion cannot call `blocker.proceed()`), and returns without changing draft or scheduling navigation.
- After a clean save completes, any pending save continuation is cleared and no stale discard navigation exists.
- Add pure helper module `apps/web/app/features/workshop/builder/deck-route-state.ts` with exact signature:
  `export interface DiscardPlan { readonly applyDraft: boolean; readonly clearPendingContinue: boolean; readonly clearPendingTab: boolean; readonly clearPendingDiscardTab: boolean; readonly resetBlockedBlocker: boolean; readonly navigateTab: "build" | "track" | null; }`
  `export function planDiscardDuringSave(input: { readonly isSaving: boolean; readonly pendingTab: "build" | "track" | null }): DiscardPlan`.
  When `isSaving` true: `applyDraft: false`, `clearPendingContinue: true`, `clearPendingTab: true`, `clearPendingDiscardTab: true`, `resetBlockedBlocker: true`, `navigateTab: null`. When false: `applyDraft: true`, `clearPendingContinue: true`, `clearPendingTab: true`, `clearPendingDiscardTab: false`, `resetBlockedBlocker: false`, `navigateTab: input.pendingTab`.
- Route `discardAndContinue` calls `planDiscardDuringSave({ isSaving, pendingTab })` and applies every plan flag on both paths: clears `pendingContinueRef`; when `clearPendingDiscardTab` sets pending discard tab null; when `clearPendingTab` sets pending tab null; when `resetBlockedBlocker` and blocker blocked calls `blocker.reset()`; if `!applyDraft` returns without changing draft; if `applyDraft` resets draft to baseline and sets editorIntent, then if blocker is blocked calls `blocker.proceed()`, else if `navigateTab` is non-null calls `setPendingDiscardTab(navigateTab)`.
- Tests in `apps/web/app/features/workshop/workshop-deck-route-component.test.tsx` (createMemoryRouter + RouterProvider, fixture loader/action with gated Deferred save, mocked `useWorkspaceSession` and `useNotify`): Discard button disabled while `isSaving`; pure `planDiscardDuringSave` unit test; normal blocked-navigation Discard calls `blocker.proceed()` and lands on the target; in-flight-save path asserts Discard is disabled/inert, clicks Cancel (or uses the seam), asserts pending continue/tab flags cleared and blocker unblocked, resolves the gated save, and asserts the URL stays put with no navigation.

### R4-F5 (low, fix): external reset signal resets controlled Custom mode even with same value

- Add optional `resetSignal?: number` prop to `DeckMetadataFieldsProps`. Track `lastResetSignalRef`; when controlled and `resetSignal` changes, set `controlledCustomActive(false)` and clear internal custom text regardless of value equality.
- Deck route keeps `metadataResetSignal` state and increments it after Discard, after save completion (clean reseed), and in the render-phase loader baseline reseed path when the draft is reseeded from loader props; passes it to `DeckMetadataFields`.
- Tests (`builder-components.test.tsx`): controlled Custom mode selected on `TEF-30C`, rerender with same `value` and incremented `resetSignal` hides Custom input and shows TEF-30C; without signal change same value keeps Custom active. Route component test asserts Discard, clean-save completion, and loader baseline reseed each increment signal/reset Custom mode.

### R4-F6 (low, fix): controlled open-ruleset inputs preserve typing spaces

- In `DeckMetadataFields.emit`, for `OPEN_RULESET` pass through raw `nextOpenId` and `nextOpenLabel` without `normalizeRulesetRef` trimming so controlled parent values retain trailing spaces while typing. Known ruleset ids still use `normalizeRulesetRef`.
- Tests (`builder-components.test.tsx`): controlled `DeckMetadataFields` with open ruleset, type `"Trainer Trial"` into Display name and `"trial:2024 worlds"` into id; inputs retain full text and onChange emits raw values; known ruleset change still emits normalized values.

## Code touchpoints

- `packages/logic/src/deck-builder/decklist.ts`, `packages/logic/src/deck-builder/index.ts`
- `apps/web/app/features/workshop/builder/BuilderDecklist.tsx`, `apps/web/app/features/workshop/builder/deck-route-state.ts` (new)
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
- `apps/web/app/features/workshop/DeckMetadataFields.tsx`
- Tests: `packages/logic/src/deck-builder/decklist.test.ts`, `apps/web/app/features/workshop/builder/builder-components.test.tsx`, `apps/web/app/features/workshop/workshop-deck-route-component.test.tsx` (new)

## Verification commands

- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter web test`
- `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop tests/e2e/workshop.spec.ts --workers=1`
- `pnpm lint && pnpm typecheck && pnpm test`

## Rollback and stop points

- Roll back the round-4 review-fix commit on `feat/125-deck-builder-workshop`; no data migration.
- Stop if exact-key operations require changing the `Decklist` schema or parser output, or if `resetSignal` requires changing controlled save payloads.

## Docs and status

- After this revision passes challenge, set `docs/specs/2026-12-24-deck-builder-review-2.md` frontmatter `status: superseded` and this spec `status: active`.

## Open gaps

- R4-F1/R4-F2 coverage fidelity remains a separate follow-up task authorized separately.
