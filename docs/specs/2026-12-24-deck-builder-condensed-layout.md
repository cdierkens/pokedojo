---
title: Deck builder condensed layout and mobile deck sheet
status: active
date: 2026-12-24
Amends: docs/specs/2026-12-24-deck-builder-review-3.md
Ticket: https://github.com/cdierkens/pokedojo/issues/125
Pull request: https://github.com/cdierkens/pokedojo/pull/584
Approval: human design decision 2026-12-24 (mobile bottom bar + deck sheet)
---

# Deck builder condensed layout and mobile deck sheet

## Context

Follow-up from dev testing of the printing-aware deck builder (PR #582/#583).

## Approved design

- Desktop: search left, decklist right widened to 27rem; search results use compact assembly rows (thumbnail when available, card name, set code/number, rarity, type/category, function badge, play rate, Add).
- Compact rows retain card inspection through a per-row Details toggle that expands the full CardFace.
- Mobile: search-first single column; fixed bottom bar shows deck count and opens a View deck dialog containing the editable decklist; footer action is Done; content clears the bar with bottom padding.
- Decklist wrapper matches Panel radius (`rounded-lg`) to avoid corner clipping; decklist rows wrap controls below content when narrow.
- Filters button matches search input height.

## Verification

- `pnpm lint`, `pnpm typecheck`, `pnpm test`
- Workshop Playwright under emulators, including mobile bottom bar/sheet test.
