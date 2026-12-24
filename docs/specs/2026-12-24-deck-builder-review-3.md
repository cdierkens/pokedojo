---
title: Printing-aware deck builder in Workshop (review fix round 3)
status: draft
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

## Change summary

### R4-F4 (block, fix): row actions target the exact stored printing, not canonical key

- Add `exactPrintingKey(ref: CardReference): string` in `packages/logic/src/decklist/printing.ts`: `${ref.setCode}:${ref.collectorNumber}` verbatim (no case/padding normalization). Export it from `packages/logic/src/decklist/index.ts`.
- Change `decrementPrinting`, `incrementPrinting`, `removePrinting` in `packages/logic/src/deck-builder/decklist.ts` to match entries by exact ref values parsed from the key (setCode and collectorNumber raw equality), not `canonicalPrintingKey`. `addPrinting` keeps canonical matching for adding a printing already present in a padded form.
- `BuilderDecklist` computes row key with `exactPrintingKey(entry.ref)` for Minus/Plus/Trash actions; React key stays raw ref.
- Tests (logic): decklist with `SCR:058` and `SCR:58` entries: increment/decrement/remove on `SCR:58` changes only that row; padded row untouched; same for duplicate identical lines where two entries share raw key: row actions change the first matching raw entry only and remove deletes only one matching raw entry. Component test: render two rows sharing canonical key, click Minus/Trash on second row payload only changes second row.

### R4-F3 (medium, fix): Discard during in-flight save cannot navigate or leave stale draft

- While `isSaving`, the unsaved dialog disables `Discard and continue` (Cancel stays enabled and clears `pendingContinueRef`).
- `discardAndContinue` when `isSaving` returns after clearing `pendingContinueRef` and `pendingTab` without changing draft, scheduling navigation, or clearing blocker; no `pendingDiscardTab` is set.
- After a clean save completes, any pending save continuation is cleared and no stale discard navigation exists.
- Tests: route component or helper test asserting Discard disabled while `isSaving`; discardAndContinue during in-flight save leaves draft and URL unchanged after save resolves.

### R4-F5 (low, fix): external reset signal resets controlled Custom mode even with same value

- Add optional `resetSignal?: number` prop to `DeckMetadataFieldsProps`. Track `lastResetSignalRef`; when controlled and `resetSignal` changes, set `controlledCustomActive(false)` and clear internal custom text regardless of value equality.
- Deck route keeps `metadataResetSignal` state incremented after Discard and after save completion (clean reseed), and passes it to `DeckMetadataFields`.
- Tests (`builder-components.test.tsx`): controlled Custom mode selected on `TEF-30C`, rerender with same `value` and incremented `resetSignal` hides Custom input and shows TEF-30C; without signal change same value keeps Custom active.

### R4-F6 (low, fix): controlled open-ruleset inputs preserve typing spaces

- In `DeckMetadataFields.emit`, for `OPEN_RULESET` pass through raw `nextOpenId` and `nextOpenLabel` without `normalizeRulesetRef` trimming so controlled parent values retain trailing spaces while typing. Known ruleset ids still use `normalizeRulesetRef`.
- Tests (`builder-components.test.tsx`): controlled `DeckMetadataFields` with open ruleset, type `"Trainer Trial"` into Display name and `"trial:2024 worlds"` into id; inputs retain full text and onChange emits raw values; known ruleset change still emits normalized values.

## Code touchpoints

- `packages/logic/src/decklist/printing.ts`, `packages/logic/src/decklist/index.ts`, `packages/logic/src/deck-builder/decklist.ts`, `apps/web/app/features/workshop/builder/BuilderDecklist.tsx`
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
- `apps/web/app/features/workshop/DeckMetadataFields.tsx`
- Tests: `packages/logic/src/deck-builder/decklist.test.ts`, `packages/logic/src/decklist/printing.test.ts`, `apps/web/app/features/workshop/builder/builder-components.test.tsx`

## Verification commands

- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter web test`
- `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop tests/e2e/workshop.spec.ts --workers=1`
- `pnpm lint && pnpm typecheck && pnpm test`

## Rollback and stop points

- Roll back the round-3 fix commit on `feat/125-deck-builder-workshop`; no data migration.
- Stop if exact-key operations require changing the `Decklist` schema or parser output, or if `resetSignal` requires changing controlled save payloads.

## Docs and status

- After this revision passes challenge, set `docs/specs/2026-12-24-deck-builder-review-2.md` frontmatter `status: superseded` and this spec `status: active`.

## Open gaps

- R4-F1/R4-F2 coverage fidelity remains a separate follow-up task authorized separately.
