---
title: Deck Workshop tracker article screenshots and visuals
status: shipped
date: 2026-12-23
---

# Deck Workshop tracker article screenshots and visuals

## Source

- Article: `apps/web/app/content/articles/track-matches-deck-workshop.mdx` (branch `docs/workshop-tracker-article`)
- Article route and MDX component map: `apps/web/app/routes/articles.$slug.tsx`
- Capture pattern: `apps/web/scripts/generate-brand-assets.mts` (Effect script driving Playwright Chromium)
- Emulator harness: `scripts/with-firebase-emulators.sh`
- Seeded E2E patterns: `apps/web/tests/e2e/tracker-sync.spec.ts`, `apps/web/tests/e2e/workshop.spec.ts`

## Goal

Make the article illustrate the real product at each step, and make every link in it resolve to a live page.

Links are already fixed on the branch (see below). Visuals are not built yet.

## Links (done on this branch)

Internal route paths that were inline code are now real anchors on `https://pokedojo.pro`, and all links were checked against production on 2026-12-23. Every one returned 200:

| Link | Target |
|---|---|
| PokeDojo | `https://pokedojo.pro` |
| Toolbelt | `https://pokedojo.pro/toolbelt` |
| Deck Workshop | `https://pokedojo.pro/toolbelt/workshop` |
| Sign in | `https://pokedojo.pro/account` |
| Connect PTCGL Tracker | `https://pokedojo.pro/account/tracker` |
| Workshop Inbox | `https://pokedojo.pro/toolbelt/workshop/inbox` |
| Privacy notice | `https://pokedojo.pro/privacy` |
| PTCGL Tracker repo | `https://github.com/cdierkens/ptcgl-battle-log-tracker` |
| Tracker releases | `https://github.com/cdierkens/ptcgl-battle-log-tracker/releases` |

Guard to add: a unit test over `track-matches-deck-workshop.mdx` that every markdown link is an absolute `https://` URL on `pokedojo.pro` or `github.com/cdierkens`, so a relative path or placeholder can't slip back in. Reachability stays a release-stage check (curl each URL), because external uptime is not a CI concern.

## Visual approach

- **Use real product screenshots, no stock art, no diagrams.** The article describes concrete screens (deck page, game review, Inbox, Connect page, tracker Settings). Screenshots of those screens are the proof, and a diagram would only repeat the headings.
- **No hero image.** The page opens with a text-led intro like the other articles; the first figure lands in the manual flow and shows the Workshop with real content.
- **Six screenshots.** Five from the PokeDojo web app, one from PTCGL Tracker's Sync settings. All dark theme, because the site renders dark (`<html className="dark">` in `apps/web/app/root.tsx`).
- **Capture from the local emulator, never production.** A scripted Playwright run under `with-firebase-emulators.sh` creates a demo workspace through the real UI, so the screenshots show real parsing, real matchup aggregation and real inbox rows without touching any real account or data. Emulator tokens are disposable.
- **Commit the PNGs, commit the capture script, do not run capture in CI.** Same posture as brand assets: outputs are committed, the script exists so they can be regenerated when the UI changes.
- **One manual screenshot.** The tracker is a Tauri desktop window, outside Chromium, so its Sync settings shot is captured by hand from `pnpm tauri dev` in `ptcgl-battle-log-tracker` and dropped into the same folder. If the app state can't be staged cleanly without a real token, drop that shot and keep the five web shots; the article still reads correctly.
- **Optimised full-note figure, not card thumbnails.** Figures span the article column at a fixed aspect ratio with a caption, rendered from a dedicated `Figure` MDX component built on the `Image` primitive from `@pokedojo/ui`.

## Shot list

Files land in `apps/web/public/images/articles/track-matches-deck-workshop/`.

| File | Screen | State to stage | Placement in the article | Caption |
|---|---|---|---|---|
| `01-paste-game.png` | Deck page with **Add game** panel open (`/toolbelt/workshop/{deckId}`) | Signed-in demo account; one deck named Slowking with a pasted TCG Live list and format set; the log textarea filled with a real log from the parser fixtures | "Log a game" | Pasting a TCG Live log on the deck page. Result and stats are read from the log. |
| `02-game-review.png` | Game review (`/toolbelt/workshop/{deckId}/{gameId}`) | A winning game; top of page showing the four summary tiles and the first turns of the event list | "Read the game" | The game review: result, turns, prizes and knockouts first, then the full play-by-play. |
| `03-matchups.png` | Deck page **Matchups** section, element screenshot | 8 to 10 games across 3 tagged opponent archetypes, with a mix of wins and losses; `archetype_profiles` and `matchup_baselines` seeded in the emulator so the Expected WR% column shows real numbers instead of dashes | "Watch the matchup table" | The Matchups table across the deck lineage, with each matchup's record, win rate, tournament baseline and average turns. |
| `04-inbox.png` | Workshop Inbox (`/toolbelt/workshop/inbox`) | 4 to 6 pending synced logs with distinct opponents and results, two rows selected, the deck picker and **Assign** button visible, at least one row with a deck hint | "Play, then clear the Inbox" | Logs delivered by PTCGL Tracker wait in the Inbox until you assign them to a deck. |
| `05-connect-tracker.png` | Connect PTCGL Tracker (`/account/tracker`) | Signed-in demo account with one connected device, and the minted-config panel visible from adding a second device; token is emulator-only | "Connect it once" | Adding a device shows the destination config once. Paste it into the tracker's Sync settings. |
| `06-tracker-sync-settings.png` | PTCGL Tracker desktop app, Settings → Sync | PokeDojo destination present in the list with the **Send deck identity** toggle off; no real token or handle visible in the frame | "Connect it once" | The tracker's Sync settings after pasting the config. The switch turns syncing to PokeDojo on or off. |

Optional if it stages cleanly: a second tracker shot of the capture drawer after a match, which would replace or follow `06`. Not required for the article to work.

Alt text per figure is written when the figure is added, describing what the screen shows and the takeaway rather than repeating the caption. Every figure gets explicit `width` and `height` to avoid layout shift.

## Capture pipeline

- `apps/web/scripts/capture-article-shots.mts`, written as an Effect script with typed errors so it passes the repo's lint (same shape as `generate-brand-assets.mts`; no `try/catch`, no `Promise`, no `console`).
- Run with `bash scripts/with-firebase-emulators.sh pnpm --filter web article:capture`. That gives the web server and browser the emulator env (`FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `GOOGLE_CLOUD_PROJECT=demo-pokedojo`) so the Workshop's server-side loaders and actions hit emulated Firestore.
- **Seed non-UI data first.** `archetype_profiles` and `matchup_baselines` have no app write path, so the script writes fixed fixture docs to emulator Firestore over REST before opening the browser. Without baselines the Expected WR% column renders a placeholder dash, which looks broken in a screenshot.
- **Drive the UI for everything the user does.** Sign in through the email-link flow using the auth emulator OOB codes (the pattern in `tracker-sync.spec.ts`), create the deck, paste game logs one at a time, mint a tracker token, and POST synced logs to `/api/battle-logs` so the Inbox rows carry real previews and deck hints. Playwright only screenshots at the end.
- **Use distinct real logs.** Game logs come from `packages/logic/src/game-log/__tests__/fixtures` (each parses to a different opponent and result). Different logs keep the dedupe key unique; the same log cannot create two games.
- **Screenshot settings.** Chromium with `deviceScaleFactor: 2`, desktop viewport `1280x800` for full-page shots, element screenshots for the Matchups section, `reducedMotion: "reduce"`, and wait for hydration, fonts and image loads before capture. PNG for crisp UI text. Target under about 400 KB per image; shrink the crop or viewport if one runs over.
- **No production credentials, no real email addresses.** Use a `.test` email in the auth emulator and labels like "Gaming PC". The emulator is torn down after the run.

## Rendering and tests

- Add `ArticleFigure` (in `apps/web/app/features/articles/`) and register it as `Figure` in the `MDXComponents` map in `apps/web/app/routes/articles.$slug.tsx`, next to `CardStrip` and `YouTube`. Props: `src`, `alt`, `caption`, `width`, `height`. Render `<figure className="not-prose my-8">`, the `Image` primitive from `@pokedojo/ui` with rounded border and shadow matching `YouTubeEmbed`, and `<figcaption>` in `text-sm text-content-subtle`. Semantic tokens only.
- Author figures in MDX as `<Figure ... />`, not markdown `![]()`, so the caption and styling come through. `alt` is required; reject an image with no alt.
- Unit test (`apps/web/app/features/articles/article-figures.test.ts` or alongside existing article tests):
  - every `<Figure>` in `track-matches-deck-workshop.mdx` has `src`, `alt`, `caption`, `width` and `height`;
  - each `src` resolves under `apps/web/public/`, is a non-empty PNG, and its IHDR dimensions match the declared `width` and `height` (decode with `node:fs` like `apps/web/app/lib/site-assets.test.ts`);
  - links in the article match the allowed-host rule above.
- Extend `apps/web/tests/e2e/articles.spec.ts` to open the article and assert every figure image loads (`naturalWidth > 0`) and the links carry absolute URLs. The content project already runs against the Vite dev server with `public/` served.
- Add an `article:capture` script to `apps/web/package.json` and include the script in `apps/web/tsconfig.json` the way `generate-brand-assets.mts` is included.

## Repo facts

- `apps/web/app/routes/articles.$slug.tsx` builds `MDXComponents` with `a: TextLink`, `Card`, `CardStrip`, `LogicNode`, `YouTube` and typography overrides; there is no `img` or `figure` mapping today.
- `apps/web/app/content/articles` has 14 articles. Existing rich visuals are card strips and YouTube embeds; no article currently ships a screenshot.
- `@pokedojo/ui` exports `Image` (skeleton while loading, broken-image fallback, requires `alt`).
- `apps/web/public/images/` currently holds only `logo.png` and `og-default.png`; files in `apps/web/public` are served by Vite in dev and by `apps/web/server.js` in production.
- `apps/web/scripts/generate-brand-assets.mts` shows the pattern for a Playwright-driven Effect script, and `apps/web/tsconfig.json` already includes `scripts/**/*.mts`.
- `apps/web/tests/e2e/tracker-sync.spec.ts` already has email-link sign-in through the auth emulator and a `DECK` fixture; `apps/web/tests/e2e/workshop.spec.ts` has a sample log and the deck/game flow.
- `scripts/with-firebase-emulators.sh` starts auth and firestore emulators under project `demo-pokedojo`, exports server-side emulator env, and tears them down when the command exits.
- `MatchupTable` displays Expected WR% as `—` when no baseline exists for the opponent archetype (`MatchupTable.tsx` `metaLabel`); rows with no tagged archetype show the "Tag opponent archetypes to see matchups." empty state.

## Rejected alternatives

- **Screenshots from production:** risks capturing real accounts, handles or tokens, and is not reproducible as local data changes.
- **Raw markdown images with browser default styling:** no caption, no width/height, and inconsistent borders in dark mode.
- **A diagram or illustrated flow:** the article's value is showing the actual Workshop and Inbox; a diagram adds words without evidence.
- **GIF or video walkthrough:** heavier to produce and review, and the tracker already has a demo reel in its own README. A static set matches the article.
- **Screenshot diff tests in CI:** pixel baselines break on every unrelated UI tweak and add review noise. Existence and dimension checks catch the real failure (a missing or misplaced file).

## Out of scope

- Card strips or YouTube embeds in this article; it has no decklist or video content.
- Changing the article's copy or structure beyond placing figures and captions.
- Automating the PTCGL Tracker window screenshot in CI (macOS-only Tauri window, needs the desktop app running).
- Light-theme screenshots.

## Steps

1. Add `ArticleFigure` and register `Figure` in the article route.
2. Add the fixture data (profiles, baselines, logs) and the capture script; run it under the emulator harness and produce the five web PNGs.
3. Capture the tracker Sync settings shot by hand from `pnpm tauri dev` (or drop it if it cannot be staged cleanly).
4. Add figure tags with alt text and captions to the article; verify sizing and page layout at mobile and desktop widths.
5. Add the figure/asset/link unit tests and the article E2E check; run web tests, typecheck, lint and build.
6. Re-check every article link returns 200; commit, push and open the PR update.
