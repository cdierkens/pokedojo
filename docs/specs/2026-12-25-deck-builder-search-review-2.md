---
title: Streamline deck builder search (review fix round 2)
status: active
date: 2026-12-25
Supersedes: docs/specs/2026-12-25-deck-builder-search-review-1.md
---

# Streamline deck builder search (review fix round 2)

## Source

- Ticket: [#587](https://github.com/cdierkens/pokedojo/issues/587) `feat(web): streamline deck builder search`
- Plan: `docs/plans/2026-12-25-deck-builder-search.md` (active; plan check round 3 pass/proceed 90)
- Prior spec: `docs/specs/2026-12-25-deck-builder-search-review-1.md` (active; spec check round 2 pass/proceed 92)
- Review: `docs/reports/review-change-587-deck-builder-search-round-2.report.json` (revise at confidence 88)
- Accepted findings this revision: T2r (medium/fix), T2b (low/fix), T3r (low/fix), T6r (low/fix); advisory A-R2-1 (low/advisory) taken as the small IME guard. Rejected A4 carried forward. No behavior/scope change beyond prior approved behavior and the advisory guard.

Everything in the prior spec stays in force except the deltas below.

## Change summary

- **T2r + T3r:** The Show-more error/Retry test uses a non-empty submitted query and Trainer facet, asserts q/cat/limit/offset on the failed page and both Retry calls, stubs umami, and asserts only the initial search emits builder-search (page failures and retries emit zero additional events).
- **T2b:** New initial-error Retry snapshot test submits a non-empty query with a facet, changes input and staged filters before Retry, and asserts Retry uses the original q/facet/limit/offset.
- **T6r:** Superseded page test first produces a visible `Could not load more cards` error, starts a pending Retry, then submits a new search; asserts visible error clears, Show more re-enables, pending page signal aborts, and late rows are ignored.
- **A-R2-1:** Combobox Enter capture handler returns early when `event.nativeEvent.isComposing` is true (IME composition), matching React Aria, with a composition unit test.

## Code touchpoints

### `packages/ui/src/components/Combobox.tsx`

- In `ComboboxInput`'s `onKeyDownCapture`, add `if (event.nativeEvent.isComposing) return;` before checking Enter/onSubmit. Normal Enter handling unchanged.

### `packages/ui/src/__tests__/combobox.test.tsx`

- Import `fireEvent` from `@testing-library/react` (or equivalent helper) and add a test: type `ultra` with options open, dispatch native `keydown` `{ key: "Enter", bubbles: true, cancelable: true, isComposing: true }` on the input -> `onSubmit` not called; then normal Enter still calls `onSubmit` once.

### `apps/web/app/features/workshop/builder/builder-components.test.tsx`

- **Show-more error/Retry test (T2r/T3r):** Set `window.umami = { track: trackMock }` before rendering/submitting (so the initial settled search is tracked). Before first search, apply Trainer filter, type `ultra`, press Enter; assert initial URL has `cat=trainer`, `q=ultra`, `limit=10`, `offset=0`. After initial response success assert track called once with builder-search success. Click Show more (response malformed -> `Could not load more cards`), click Retry (pending deferred, then unavailable envelope), click Retry again (success 2 rows); assert every call index 1, 2, 3 has `offset=10`, `limit=10`, `q=ultra`, `cat=trainer`, and trackMock remains called exactly once (no page events).
- **New initial Retry snapshot test (T2b):** Apply Trainer filter, type `ultra`, press Enter; first response unavailable -> `Search unavailable`. Change input to `ball` with `fireEvent.change`, open Filters and toggle Trainer off, apply; click Retry; mock second response success; assert fetch call 1 (retry) has `q=ultra`, `cat=trainer`, `limit=10`, `offset=0`.
- **Superseded page test (T6r):** Mock sequence: (1) initial search 10 rows totalMatching 12; (2) Show more -> unavailable/malformed error response -> Callout `Could not load more cards` visible; (3) Retry -> deferred pending capturing AbortSignal; (4) new search -> 1 row totalMatching 12. After step 2, click Retry so pending page is active and Callout stays mounted; type `new`, press Enter; assert call 3 served new search, page AbortSignal aborted, Callout gone, Show more enabled, ResultCount `Top 1 of 12 cards`; resolve pending page rows 11/12 and assert `ASC 11` absent and top-1 count remains.

## Data and interface shapes

No interface or wire-shape changes. Combobox props unchanged; runtime event guard only.

## Test cases

1. **(ui) IME Enter guard:** with options open, composing Enter (native isComposing true) does not call onSubmit or close/submit; normal Enter after composition calls onSubmit once.
2. **(builder) Show-more failed page/retry URL + analytics (T2r/T3r):** with umami stub installed before initial submit, Trainer facet and `q=ultra`, failed Show more call and both Retry calls use `cat=trainer`, `q=ultra`, `limit=10`, `offset=10`; only initial search emits builder-search, page failure/retries emit none.
3. **(builder) Initial error Retry snapshot (T2b):** after failed search with Trainer/ultra, changing input to ball and removing Trainer before Retry still requests `q=ultra`, `cat=trainer`, `limit=10`, `offset=0`.
4. **(builder) Superseded page after visible error (T6r):** visible page error + pending Retry, then new search clears Callout, aborts page signal, re-enables Show more with new count, and ignores late page rows.
5. Existing review-1 14 test cases remain in force; T2r/T3r/T6r replace/extend prior weaker assertions.

## Verification commands

- `pnpm --filter @pokedojo/ui test`
- `pnpm --filter @pokedojo/ui build-storybook`
- `pnpm --filter web test -- app/features/workshop/builder/builder-components.test.tsx app/features/workshop/builder/search-api.test.ts app/features/workshop/builder/card-names.test.ts app/features/workshop/api-card-search-route.test.ts app/features/workshop/api-card-names-route.test.ts app/features/workshop/workshop-deck-route-component.test.tsx`
- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter @pokedojo/db test`
- `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop tests/e2e/workshop.spec.ts --workers=1`
- `pnpm lint`, `pnpm typecheck`, `pnpm test`
- Payload evidence unchanged (fixture comparison remains smaller than baseline).

## Docs and generated updates

- On pass, mark prior review-1 spec `status: superseded` (no body rewrite), activate this spec, update `docs/INDEX.md` links to this active revision, and record on ticket #587. No migration/generated changes.

## Rollback and stop points

Revert review-2 fix commit(s); no data changes. Stop if IME test cannot simulate native isComposing or if new snapshot/error tests reveal a real behavior defect, or if any gate fails.

## Open gaps

None. Round-2 findings are test coverage plus advisory IME guard; no product decisions.
