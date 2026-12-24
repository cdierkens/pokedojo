---
title: Deck Workshop tracker article mobile screenshots
status: shipped
date: 2026-12-23
---

# Deck Workshop tracker article mobile screenshots

## Source

- Article: `apps/web/app/content/articles/track-matches-deck-workshop.mdx`
- Follows: `docs/plans/2026-12-23-workshop-tracker-article-visuals.md`
- Figure component: `apps/web/app/features/articles/ArticleFigure.tsx`
- Image primitive: `packages/ui/src/components/Image.tsx`
- Capture script: `apps/web/scripts/capture-article-shots.mts`
- Emulator harness: `scripts/with-firebase-emulators.sh`

## Goal

Make the article's five product screenshots readable on a phone. The desktop screenshots stay the default; narrow viewports get phone-width captures of the same states, with the same alt text and captions and no layout shift.

## Approach

- **Art direction with `<picture>`.** Extend the `@pokedojo/ui` `Image` primitive with optional `<source>` entries and pass one mobile source from `ArticleFigure` at `(max-width: 767px)`. The browser picks one image, so mobile does not download desktop bytes.
- **Capture the same five states twice.** The Effect capture script runs the full UI flow once in the desktop context (`1280x900`) and once in a phone context (`390x844`, `isMobile`, `hasTouch`), resetting and reseeding the emulators between runs. Mobile PNGs land under `apps/web/public/images/articles/track-matches-deck-workshop/mobile/`.
- **Same figure count and copy.** No separate mobile figure blocks or duplicate articles; each `<Figure>` carries its desktop and mobile dimensions.
- **Responsive fixes uncovered by the phone pass.** The matchups table scrolls sideways on narrow screens instead of clipping the last columns, and game-review rows stack the template key over the raw text below the `md` breakpoint.

## Shot list

| File | Desktop source | Mobile source | State |
|---|---|---|---|
| `01-paste-game.png` | `01-paste-game.png` | `mobile/01-paste-game.png` | Slowking deck page, Add game panel open, log pasted |
| `02-game-review.png` | `02-game-review.png` | `mobile/02-game-review.png` | Winning game review at the top |
| `03-matchups.png` | `03-matchups.png` | `mobile/03-matchups.png` | Matchups section with records, expected WR% and average turns |
| `04-inbox.png` | `04-inbox.png` | `mobile/04-inbox.png` | Inbox with four pending logs, first deck hint, two selected |
| `05-connect-tracker.png` | `05-connect-tracker.png` | `mobile/05-connect-tracker.png` | Connect PTCGL Tracker with device, config JSON, connected list |

## Tests

- `packages/ui` image test covers optional `<source>` children inside `<picture>`.
- `ArticleFigure` tests cover mobile props, `<source>` attributes, and rejection of partial or non-article mobile paths.
- `article-figures.test.ts` checks both PNG sets exist, match declared dimensions, and each figure carries desktop and mobile props.
- `articles.spec.ts` verifies images load at desktop width and that every figure switches to its mobile source at a 390px viewport.

## Out of scope

- Light theme screenshots.
- Per-device crops beyond one phone layout.
- Changing the article copy or desktop screenshot framing.
