# Deck Workshop tracker article mobile screenshots

Status: implemented
Date: 2026-12-23

Plan: `docs/plans/2026-12-23-workshop-article-mobile-shots.md`

## Interfaces

### `@pokedojo/ui` `Image`

```ts
export interface ImageSource {
  readonly height: number;
  readonly media: string;
  readonly srcSet: string;
  readonly width: number;
}

export type ImageProps = Omit<React.ImgHTMLAttributes<HTMLImageElement>, "onError" | "onLoad"> & {
  readonly sources?: readonly ImageSource[];
};
```

`Image` renders the existing wrapper, skeleton and fallback. When `sources` is non-empty it wraps the `<img>` in `<picture className="contents">` and renders each entry as `<source height media srcSet width />` before it. Callers without `sources` keep the existing `span > img` markup.

### `ArticleFigure`

```ts
type Dimension = number | string;

export interface ArticleFigureProps {
  readonly alt: string;
  readonly caption: string;
  readonly height: Dimension;
  readonly mobileHeight?: Dimension;
  readonly mobileSrc?: string;
  readonly mobileWidth?: Dimension;
  readonly src: string;
  readonly width: Dimension;
}
```

- Returns `null` for the existing invalid base cases.
- When any mobile prop is present, all three are required: `mobileSrc` must start with `/images/articles/` and `mobileWidth`/`mobileHeight` must be positive integers. Numeric strings are accepted because `markdown-to-jsx` passes `{780}` as `"780"`. Otherwise the component returns `null`.
- Passes one `ImageSource` with `media: "(max-width: 767px)"` to `Image`; no mobile props means no `<source>`.
- Alt text and caption are shared between the two images.

### Article MDX

Each `<Figure>` adds `mobileSrc`, `mobileWidth`, `mobileHeight` beside the existing desktop props. No other props or section order change.

### Capture script

- `apps/web/scripts/capture-article-shots.mts` captures both profiles: desktop (`1280x900`) and phone (`390x844`, `isMobile: true`, `hasTouch: true`), both at `deviceScaleFactor: 2`.
- Each profile resets and seeds emulator Firestore and Auth, then runs the existing sign-in, deck creation, game log, tagging, tracker mint, Inbox POST and capture flow.
- Desktop PNGs remain at `apps/web/public/images/articles/track-matches-deck-workshop/*.png`; mobile PNGs go to `apps/web/public/images/articles/track-matches-deck-workshop/mobile/*.png` with the same base names.
- Mobile capture uses the same states as desktop; framing is adjusted only if the mobile layout needs it for the UI to be readable.
- Mobile PNG dimensions: `01-paste-game`, `02-game-review`, `04-inbox` are `780x1688`; `03-matchups` is `684x878`; `05-connect-tracker` is `780x2356`.
- Prints `Captured 10 article screenshots in apps/web/public/images/articles/track-matches-deck-workshop.`
- `scripts/with-firebase-emulators.sh` stops the emulator process tree and falls back to SIGKILL after 10s, so capture runs exit cleanly.

### Responsive fixes

- `apps/web/app/features/workshop/MatchupTable.tsx`: the table wrapper scrolls horizontally (`overflow-x-auto`) so all columns stay reachable on a phone.
- `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`: `EntryRow` stacks the template key over the raw text below the `md` breakpoint and keeps the desktop side-by-side layout above it.

## Tests and verification

```sh
pnpm --filter @pokedojo/ui test
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
bash scripts/with-firebase-emulators.sh pnpm --filter web article:capture
pnpm --filter web exec playwright test --project=content tests/e2e/articles.spec.ts
```

- Guard test expects exact desktop and mobile dimensions for all five figures and verifies both PNG signatures and IHDR sizes.
- E2E checks desktop images load, then switches to `390x844` and checks every image's `currentSrc` points at `/mobile/` and loads.
