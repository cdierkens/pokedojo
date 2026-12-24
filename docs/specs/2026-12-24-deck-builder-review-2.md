---
title: Printing-aware deck builder in Workshop (review fix round 2)
status: draft
date: 2026-12-24
Supersedes: docs/specs/2026-12-23-deck-builder-review-1.md
---

# Printing-aware deck builder in Workshop (review fix round 2)

## Source

- Ticket: [#125](https://github.com/cdierkens/pokedojo/issues/125)
- Plan: `docs/plans/2026-12-23-deck-builder.md` (active; round-6 pass/90)
- Prior spec: `docs/specs/2026-12-23-deck-builder-review-1.md` (active; round-3 pass/90)
- Review: `docs/reports/review-change-125-round-3.report.json` (fail/escalate, confidence 90; R3-F1–R3-F8)

Everything in the prior spec stays in force except the deltas below.

## Change summary (by finding)

### R3-F1 (fix): controlled DeckMetadataFields keeps Custom format usable

- Controlled mode never resets the Custom selection when `value.format` becomes null or empty because of the user editing inside the custom input. Reset controlled Custom mode only when the controlled ruleset (`id`/`label`) changes, or when an external non-empty value switches to an in-options format while Custom mode is active.
- Selecting `Custom…` while the controlled value is an in-options format seeds the custom input from that current value and emits that same format value until the user edits; `formatChoice` stays `CUSTOM_FORMAT` and `customFormatVisible` stays true.
- Clearing the custom input emits `format: null` but keeps the Custom input visible until the user selects another format or changes ruleset.
- `formatChoice` / `customFormat` in controlled mode derive from `value` when Custom mode is inactive; internal format state is used only when Custom mode is active or when uncontrolled.
- Tests: rerender controlled `DeckMetadataFields` with a non-null in-options format, select Custom → custom input appears prefilled and format not cleared; clear custom input → input remains visible and emits null; ruleset change resets Custom mode.

### R3-F2 (fix): route, component, and E2E coverage for round-2 state machine

Add tests:
- Route component tests (render the deck route with a data router and mocked fetchers/route context): updateMetadata paste preservation, edits during in-flight save + loader reseed, Discard intent reset/no false note, disabled fallback preserves non-empty builder edits in `pasteText`, pendingSaveRef cleared after save so later loader reseed applies, Cancel during Save-and-continue does not navigate, Track clicked during in-flight save closes on clean completion, empty-section snapshot equality navigates cleanly.
- Component tests in `builder-components.test.tsx`: abort on unmount/new submit/mode switch, latest-request guard, mode/Filters disabled while searching, Function materialized submit URL carrying `m=1`/`p*`/`t`/`v`, changed-q reparse, two consecutive filter submits retaining `t`/`v`, Clear after settled response issues no request, Cards→Function does not fold Cards response, I/J/No mark chips, locked set/range/function controls, controlled Custom round trip. Basic Energy over four in UI.
- E2E `workshop.spec.ts`: disabled fallback with non-empty saved builder edits preserves list; Standard→non-Standard preserves paste edits; back-to-Standard reparses gated on flag; invalid-paste Save/Save-and-continue; Cancel unsaved dialog leaves edits; metadata-only save creates no version; paste Copy list payload; validation warnings; Function parsed badges/locks/Clear; basic Energy over four.

### R3-F3 (fix): test fidelity residuals

- Firestore mock `matchesFilters` supports `array-contains` and string/number comparisons; add tests with mixed regulation marks proving `listStandard` min/max predicates filter and a searchByToken fixture with non-matching docs proving token filter.
- Add `StandardCardPoolLayer`/`CardBuilderSearchLayer` singleton identity tests using mock layers + `reset*ForTests`.
- Add pool leader interruption test: interrupting leader completes waiters without unhandled interruption and later gets retry.

### R3-F4 (fix): clear pendingSaveRef

Set `pendingSaveRef.current = null` at the end of save completion and on save failure so `saveCompleting` is not stuck true after the first save and later loader reseeds still apply.

### R3-F5 (fix): snapshot decklist equality round trip

Compare live vs snapshot decklists through the pinned `toDecklist(parseDecklist(serializeDecklist(...)))` on both sides, including stored empty-section cases.

### R3-F6 (fix): save/cancel/track races

- `closeUnsaved` and `discardAndContinue` clear `pendingContinueRef.current`.
- Clean save completion with a pending unsaved-tab dialog and no explicit Save-and-continue clears `pendingTab` and schedules navigation via `pendingDiscardTab`; Cancel during save clears pending continue so no navigation occurs.
- Edited-during-flight completion does not navigate and leaves the draft dirty.

### R3-F7 (fix): pool interruption waiters

When the leader pool load exits interrupted, complete the in-flight Deferred with a typed failure (`FirestoreConnectionError`/retryable pool error) instead of an interrupt cause; non-interrupted failures/defects continue to propagate. Delete the in-flight entry so later gets retry.

### R3-F8 (fix): paste reparse only non-empty valid decks

Only reparse paste text back to builder intent on change when text is non-empty and parsed with zero errors and `computedTotal > 0`; empty or header-only text stays in paste mode and does not unmount the textarea.

## Test cases (delta)

1. Controlled metadata Custom selection from in-options format, clearing custom value, ruleset reset.
2. Route tests for R2/R3 F1/F2/F4/F5/F6/F8 state branches.
3. Component lifecycle/materialized/filter tests and E2E additions listed under R3-F2.
4. Firestore mix-reg-mark/listStandard token filtering, layer singleton identity, pool interruption.
5. Paste textarea empty/header-only stays in paste mode.

## Verification commands

- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter @pokedojo/db test`
- `pnpm --filter web test`
- `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop tests/e2e/workshop.spec.ts --workers=1`
- `pnpm lint && pnpm typecheck && pnpm test`
- `pnpm --filter web test:coverage`

## Rollback and stop points

- Roll back round-3 fix commits on `feat/125-deck-builder-workshop`; no data migration.
- Stop if controlled Custom mode cannot be fixed without changing `DeckMetadataValue` or route contract, or if route component tests require a router harness outside `apps/web` test patterns.

## Open gaps

None.
