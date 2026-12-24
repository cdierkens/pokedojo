---
title: Deck builder condensed layout and mobile deck sheet
status: active
date: 2026-12-24
Amends: docs/specs/2026-12-24-deck-builder-review-3.md
Plan: docs/plans/2026-12-23-deck-builder.md
Pull request: https://github.com/cdierkens/pokedojo/pull/584
Approval: human design decision 2026-12-24 (desktop search-left condensed rows and mobile bottom bar + deck sheet)
---

# Deck builder condensed layout and mobile deck sheet

## Scope and overrides

- Ticket reference: PR #584; originating ticket #125 (closed by PR #582). This addendum records the human dev-feedback follow-up on 2026-12-24.
- Explicit overrides: original spec `2026-12-23-deck-builder.md:110,206` and plan `2026-12-23-deck-builder.md:65` require rendering CardFace/card link in every result row. This addendum overrides that for builder rows: compact rows are default, with an explicit per-row Details toggle rendering `CardFace` (resolved thumbnail, `zoomOnHover`) and CardLink remains available from the decklist rows. All other prior spec and plan requirements stay in force.
- Active spec lineage: `2026-12-24-deck-builder-review-3.md` remains active for its fixes; this addendum adds layout changes.

## Code touchpoints

- `apps/web/app/features/workshop/builder/BuilderResultList.tsx`: compact row (thumbnail via `result.card.image ?? cardImageUrlFromRef(result.printing.ref)`, name, liveCode/collectorNumber badge, rarity, type line, primary function badge, playRate, Add); per-row `expandedId` state in `useState<null|string>`; Details button aria `${Hide|Show} details for ${name} ${liveCode} ${collectorNumber}` with `aria-expanded`; expanded panel renders `CardFace card={{ ...result.card, image: imageUrl }} zoomOnHover`.
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`: builder grid `lg:grid-cols-[minmax(0,1fr)_27rem]` search-first DOM order; desktop decklist wrapper `hidden lg:sticky lg:top-20 lg:z-10 lg:block lg:max-h-[calc(100vh-6rem)] overflow-y-auto rounded-lg bg-background`, omitted while `mobileDeckOpen`; Build TabPanel content adds `pb-28 lg:pb-0`; fixed mobile bar `lg:hidden` with `${totalCards}/60 cards` and View deck; mobile Dialog title Decklist size lg footer Done; close clears open.
- `apps/web/app/features/workshop/builder/BuilderDecklist.tsx`: sticky wrapper uses `rounded-lg`; rows `flex-wrap`, info `min-w-28 flex-1`, controls `ml-auto`.
- `apps/web/app/features/workshop/builder/BuilderSearchPanel.tsx`: Filters button `className="h-12"`.

## Test cases (exact)

- `builder-components.test.tsx`: compact row shows rarity/type/playRate and expands Details; aria labels unique by printing; missing-code reasons rendered in row; basic Energy Add enabled; mobile sheet route test asserts seeded Slowking row, SCR 58, Add one Slowking updates count to `2/60 cards`, Done closes dialog.
- `workshop.spec.ts`: mobile viewport 390x844 test creates deck, mocks `/api/card-search**`, adds Ultra Ball, asserts View deck bar opens dialog with Ultra Ball/ASC 264, Done closes; existing 13 workshop tests cover desktop/unsaved/paste/transport. Existing desktop layout assertions cover row/columns via role queries; thumbnail fallback and zoom verified by BuilderResultList test using resolved `image` prop.
- `workshop-deck-route-component.test.tsx`: bottom-bar count text, sheet edit wiring, conditional single BuilderDecklist mount while sheet open.

## Verification

- `pnpm lint` exit 0
- `pnpm typecheck` exit 0
- `pnpm test` exit 0
- `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop tests/e2e/workshop.spec.ts --workers=1` exit 0, 14 tests
- Screenshot visual check: `/tmp/builder-desktop.png`, `/tmp/builder-mobile.png`, `/tmp/builder-mobile-sheet-2.png`

## Rollback, stop points, open gaps

- Rollback: revert PR #584 commits on `feat/deck-builder-condensed-layout`; no data migration.
- Stop if compact rows must retain full CardFace by default or if mobile sheet needs a new primitive outside existing Dialog/Button set.
- Open gaps: review-2 low findings (duplicate mobile/desktop mount hidden copy, GCS image request in E2E, global count assertion) are documented as follow-ups; no blocking gaps.
