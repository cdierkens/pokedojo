# Deck Workshop tracker article visuals

Status: implemented
Date: 2026-12-23

Plan: `docs/plans/2026-12-23-workshop-tracker-article-visuals.md`

## Goal

Give `apps/web/app/content/articles/track-matches-deck-workshop.mdx` real product screenshots through a reusable `Figure` MDX component, a committed PNG set, and a reproducible emulator capture script. Links in the article are already real and checked; this spec adds the guard test.

## Touchpoints

- `apps/web/app/features/articles/ArticleFigure.tsx`: `Figure` MDX component built on `Image` from `@pokedojo/ui`.
- `apps/web/app/features/articles/article-figures.test.ts`: figure props, PNG existence and dimensions, and article link checks.
- `apps/web/app/routes/articles.$slug.tsx`: register `Figure` in `MDXComponents`.
- `apps/web/scripts/capture-article-shots.mts`: Effect script driving Playwright against the Firebase emulators and writing the five PNGs.
- `apps/web/scripts/article-shots/fixtures.ts`: fixed demo data (decklist, archetype profiles, matchup baselines, log variants).
- `apps/web/public/images/articles/track-matches-deck-workshop/`: committed PNGs `01-paste-game.png`, `02-game-review.png`, `03-matchups.png`, `04-inbox.png`, `05-connect-tracker.png`.
- `apps/web/app/content/articles/track-matches-deck-workshop.mdx`: five `<Figure>` tags with alt text and captions.
- `apps/web/tests/e2e/articles.spec.ts`: article loads and every figure image renders with a non-zero natural width.
- `apps/web/package.json`: `article:capture` script.

## Behavior

### Figure component

- Props: `src`, `alt`, `caption`, `width`, `height`. All required strings except numeric `width`/`height`.
- Returns `null` when `src` is empty, does not start with `/images/articles/`, or when `alt` or `caption` is blank.
- Renders `<figure className="not-prose my-8">` with an `Image` from `@pokedojo/ui` (`width`, `height`, `loading="lazy"`, `alt`, `src`) styled with `w-full overflow-hidden rounded-lg border border-border bg-surface-raised shadow-md`, then `<figcaption className="mt-2 text-sm text-content-subtle">`.
- `Figure` is registered in `MDXComponents` on the article route so MDX files can author `<Figure ... />`.

### Article figures

The article uses five figures in section order: paste panel under "Log a game", game review under "Read the game", matchups under "Watch the matchup table", Inbox under "Play, then clear the Inbox", and the Connect page under "Connect it once". Each figure has descriptive alt text and a one-sentence caption from the plan's shot list. Width and height come from the captured PNGs.

### Capture script

- `apps/web/scripts/capture-article-shots.mts` is an Effect script with tagged errors and no `try`, `throw`, `new Promise`, `Promise.all`, or `console`, matching `generate-brand-assets.mts`.
- Run with `bash scripts/with-firebase-emulators.sh pnpm --filter web article:capture`.
- Uses Playwright Chromium with `deviceScaleFactor: 2` and `reducedMotion: "reduce"`.
- Clears the Firestore and Auth emulator state before seeding so repeated runs start from an empty demo workspace, then writes fixed fixtures to the emulator Firestore REST API before opening the app:
  - `archetype_profiles` for Slowking, Beedrill, Froslass, Greninja, and Mega Excadrill, using readable `archetype` ids and `variantName`s, `signatureCards` that match each archetype's cards so opponent detection resolves them, and required schema fields.
  - `matchup_baselines` for Slowking against each of the four opponent archetypes with a `formatWindow`, `lastUpdated`, `matchCount`, and `winPct`.
- Signs in through the email-link flow against the auth emulator using a `@example.com` address and the OOB codes endpoint, following `tracker-sync.spec.ts`.
- Creates the `Slowking` deck through the Workshop UI, pastes the decklist and saves it, and selects the Slowking archetype.
- Pastes eight game logs from the parser fixtures through the **Add game** form, changing opponent handles between variants so each log has a distinct dedupe key. Tags each game's opponent archetype through the game row's `Opponent archetype` picker: three Beedrill wins, two Froslass wins, two Greninja losses, one Mega Excadrill win.
- Captures the five screenshots at a `1280x900` viewport: paste panel, game review of a Slowking win, the Matchups section element, the Inbox with four pending tracker logs after minting a device token on `/account/tracker` and POSTing them to `/api/battle-logs` (two rows selected), and the Connect page with a connected device and the minted config shown. The Matchups element is scrolled clear of the sticky header, and the Connect shot is full-page so the connected device list stays in frame.
- Every run writes the PNGs under `apps/web/public/images/articles/track-matches-deck-workshop/`. The script is manual and not part of CI or `pnpm build`.
- The tracker desktop screenshot is captured by hand from `ptcgl-battle-log-tracker` if it can be staged without a real token; otherwise the article ships the five web figures.

## Verification

```sh
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
bash scripts/with-firebase-emulators.sh pnpm --filter web article:capture
```

- All article links return 200.
- The article renders the five figures on the dev site at desktop and mobile widths.
- The capture script passes on a clean emulator start.
