---
title: 2026 Pokémon TCG Wrapped article
status: active
date: 2026-12-31
---

# 2026 Pokémon TCG Wrapped article

## Source

- **Ticket:** [#637](https://github.com/cdierkens/pokedojo/issues/637) — `feat(web): publish 2026 Pokémon TCG Wrapped article` (direct ticket, `Source artifact: None`).
- **Plan:** `docs/plans/2026-12-31-pokemon-tcg-wrapped.md` (`status: active`, approved 2026-12-31).
- **Glossary and ADRs:** None. No root `GLOSSARY.md`; no ADR changes.

## Change summary

Add reusable `Stat` and `StatGrid` primitives to `@pokedojo/ui`, migrate the workshop game-review stat cards onto them, extract the article MDX component overrides into a shared module imported by both the article route and tests, publish the verified `2026-pokemon-tcg-wrapped.mdx` article, and update the tracked article count in `docs/INDEX.md`.

## Code touchpoints

### 1. Shared UI primitives

- Add `packages/ui/src/components/Stat.tsx`.
  - Export `StatProps` and `Stat`. Props extend `Omit<React.HTMLAttributes<HTMLDivElement>, "children">` with required `label: string`, `value: string`, optional `detail?: string`.
  - If `label.trim() === ""` or `value.trim() === ""`, return `null`.
  - Render a `<div>` wrapper with `cn("rounded-xl border border-border/50 bg-surface-raised p-4", className)` and spread remaining HTML attributes.
  - Render `<dt className="text-xs text-content-subtle uppercase tracking-wide">{label}</dt>` and `<dd className="text-xl font-bold mt-1">{value}</dd>`.
  - If `detail` is present and `detail.trim() !== ""`, render `<dd className="mt-1 text-sm text-content-secondary">{detail}</dd>`; otherwise render no detail element.
- Add `packages/ui/src/components/StatGrid.tsx`.
  - Export `StatGridProps` and `StatGrid`. Props extend `React.HTMLAttributes<HTMLDListElement>` and include required `children: React.ReactNode`.
  - Render `<dl className={cn("not-prose grid grid-cols-2 gap-4 md:grid-cols-4", className)} {...props}>{children}</dl>`. `not-prose` keeps Tailwind Typography `dl`/`dt`/`dd` rules from indenting or spacing the cards when the grid renders inside article prose; workshop cards are unaffected.
- Update `packages/ui/src/index.ts` to export `./components/Stat` and `./components/StatGrid`.
- Add `packages/ui/src/components/Stat.stories.tsx` in the existing `Atoms/Stat`/`Atoms/StatGrid` Storybook pattern; show a grid of 4 stats, one with a `detail`.
- Add `packages/ui/src/components/Stat.test.tsx`.

### 2. Workshop route migration

- Update `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`.
  - Import `Stat` and `StatGrid` from `@pokedojo/ui` alongside `Button`.
  - Replace the hand-written `<div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">` around the four review cards with `<StatGrid className="mb-8">`.
  - Delete the local `function Stat({ label, value }: { label: string; value: string })` at the bottom of the file.
  - Keep the existing labels and values: Result, Turns, Prizes (you / opp), KOs (you / opp).
  - No loader, action, or data changes.

### 3. Shared article MDX overrides

- Add `apps/web/app/features/articles/mdx-components.tsx`.
  - Move the `MDXComponents` object and the `ArticleCard` and `ArticleCardStripFromLoader` helper components out of `apps/web/app/routes/articles.$slug.tsx`.
  - Import `useLoaderData` in the shared module and type it against the minimal loader shape `{ readonly decklistCards: Record<string, CardFace> }`; keep the existing `ArticleCardLink`, `ArticleCardStrip`, `DeckList`, `parseDecklist`, `toDecklist`, `getDecklistFenceText`, `Callout`, typography, `LogicNode`, `TextLink`, `ArticleFigure`, and `YouTubeEmbed` behavior unchanged.
  - Export `MDXComponents` as a named export. Add `Stat`, `StatGrid`, and `Callout` entries alongside the existing overrides. Do **not** add a `table` override; existing article tables keep current rendering unchanged. Keep the existing `blockquote` mapping to `<Callout className="my-6" title="Strategy Note" variant="info">`.
  - Keep the `pre` decklist branching behavior unchanged; it continues reading `decklistCards` from `useLoaderData`.
- Update `apps/web/app/routes/articles.$slug.tsx` to import `MDXComponents` from `~/features/articles/mdx-components` and remove the moved helpers/imports. The route keeps `loader`, `meta`, `ErrorBoundary`, article layout, `Markdown options={{ overrides: MDXComponents }}`, and `CardSearch`/frontmatter logic.

### 4. Article content

- Add `apps/web/app/content/articles/2026-pokemon-tcg-wrapped.mdx` with frontmatter:

```yaml
---
title: "2026 Pokemon TCG Wrapped"
category: "Year in Review"
description: "A data-backed look back at the 2026 professional Pokemon TCG season: the players, decks, and moments that defined the year."
publishedAt: "2026-12-31"
---
```

- Required sections and content:
  - Body H1 `# 2026 Pokemon TCG Wrapped`.
  - Intro plus a single-line `<StatGrid>` with four `<Stat />` children:
    - `label="Official events"` `value="37"`
    - `label="Host countries"` `value="19"`
    - `label="Player entries"` `value="67,973"`
    - `label="Andrew Hedrick wins"` `value="3"` with `detail="Including Worlds 2026"`
  - `## The year in numbers`: concise copy plus a markdown table of key season aggregates whose values match the appendix-derived totals (37 events, 19 host countries, 67,973 player entries, 34 distinct champions, repeat champions Hedrick 3 / Matricardi 2, Dragapult 7 rank-1 finishes, Dragapult 55 Top 8 appearances).
  - `## Player of the Year: Andrew Hedrick`: three first-place finishes in 2026 (Regional Los Angeles, World Championships 2026, Regional Puebla), plus the exact single-line Callout `<Callout title="Player of the Year" variant="positive">Andrew Hedrick won three official 2026 events, including the World Championship.</Callout>`. Include a `Hedrick's 2026 Top 8 finishes` markdown table with columns `Event | Placement | Deck` and four rows, each event linked to its Limitless page: Regional Los Angeles, CA — 1st — Dragapult; Regional Indianapolis, IN — 6th — Dragapult; World Championships 2026 — 1st — Dragapult; Regional Puebla — 1st — Dragapult. Mention Matias Matricardi's 2 wins and that 34 distinct champions won the 37 events.
  - `## Deck of the Year: Dragapult`: 7 rank-1 finishes for the exact Limitless label `Dragapult`, the clear leader ahead of Basic Box, Mega Absol Box, and Gholdengo Lunatone (3 each); note the other Dragapult variants separately (Dragapult Dudunsparce 2, Dragapult Dusknoir 1). Report only the required Top 8 counts from the parsed Top 8 rows, Dragapult 55 and Dragapult Dusknoir 29, with an inline source link to the Limitless official list/37 event pages; omit other Top 8 counts. Any inline deck-win citation must resolve to a tournament that deck actually won (Slowking's wins are `/584` and `/586`, not `/550`).
  - `## The meta shift`: narrative of the 2026 season using linked Limitless event pages and existing worlds recap; no unsupported claims. State that the first twelve events produced eight distinct winning deck labels, matching the chronological appendix.
  - `## Moment of the Year`: Andrew Hedrick's Worlds 2026 final win, using `<YouTube id="KQ-32rHXKM8" start={13} title="2026 World Championships Finals: Andrew Hedrick vs Diego Cassiraga" />` and linking the worlds recap. `worlds-2026-tcg-recap.mdx` lines 39 and 520 are the source of the video id and 13-second offset; that file has no existing YouTube embed component to copy.
  - **Length:** article prose body before the `## Method and sources` appendix must be 1,500 to 2,000 words. The event appendix table is excluded from the word count.
  - `## What to watch in 2027`: short outlook tied to verified fall 2026 events and the existing rotation coverage. Attribute fall titles correctly: Basic Box won Baltimore, Nice, and Las Vegas; Dragapult won Brisbane and Louisville; Slowking won Gdańsk and Stuttgart; Alakazam Dusknoir won Frankfurt.
  - `## Method and sources`: state calendar-year window 2026-01-01 through 2026-12-31, extraction date 2026-12-31, Limitless official list URL `https://limitlesstcg.com/tournaments?type=regional,international,worlds,special&format=standard` pages 1-2, Top 8 definition (ranks 1-8 only), award tiebreak rules, host-country definition, and a `<details>` appendix table of all 37 events with columns: Date, Event, Host country, Players, Winner, Winning deck, Limitless URL. Each URL must be `https://limitlesstcg.com/tournaments/<id>`.
  - Senior and Junior Worlds champions: Jake NG (Senior) and Yuta Araki (Junior) with links to the worlds recap.
- Every markdown table in this new article must be wrapped in a raw HTML scroll container on its own lines:

```mdx
<div className="my-6 w-full overflow-x-auto">

| ... table ... |

</div>
```

  Apply this to the year-in-numbers table, the Hedrick Top 8 table, and the 37-row appendix table (including inside `<details>`). Markdown-to-jsx 9.8.0 renders markdown tables inside these raw `div` wrappers; verified locally. Existing articles are not touched and no shared `table` override is added.
- All links must be absolute `https://` URLs. Use inline markdown links for every numeric claim or award source; no placeholders, no invented statistics.

### 5. Content test

- Add `apps/web/app/features/articles/pokemon-tcg-wrapped.test.ts`.
  - Read `apps/web/app/content/articles/2026-pokemon-tcg-wrapped.mdx`.
  - Parse frontmatter with `parseArticleFile` and assert title, category, description, publishedAt.
  - Render the article body with `markdown-to-jsx` and the same exported `MDXComponents` from `~/features/articles/mdx-components` using `renderToStaticMarkup`; assert all four Stat labels and values, the exact Callout title `Player of the Year` and body `Andrew Hedrick won three official 2026 events, including the World Championship.`, the `YouTube` embed URL `https://www.youtube-nocookie.com/embed/KQ-32rHXKM8?start=13` and title `2026 World Championships Finals: Andrew Hedrick vs Diego Cassiraga`, the presence of the StatGrid `<dl>` render including `not-prose`, and that every rendered `<table>` is inside a `div` with class `my-6 w-full overflow-x-auto`. Also assert `Object.hasOwn(MDXComponents, "table")` is false so existing article tables cannot be affected. Also read `apps/web/app/routes/articles.$slug.tsx` and assert it imports shared `MDXComponents` from `~/features/articles/mdx-components`, passes `options={{ overrides: MDXComponents }}`, and does not define a local override object. This proves the single-line MDX contract, shared route wiring, and article-scoped table scroll containment.
  - Parse the 37-row event table from the `<details>` appendix; assert 37 rows, 37 unique Limitless URLs, the URL hostname/path pattern, each row's Event-cell link equals its Limitless URL, total players sum 67,973, distinct host country values 19, distinct winners 34, only Andrew Hedrick (3) and Matias Matricardi (2) win more than once, the full rank-1 deck distribution (Dragapult 7, Gholdengo Lunatone 3, Mega Absol Box 3, Basic Box 3, Grimmsnarl Froslass 2, Gardevoir 2, N's Zoroark 2, Dragapult Dudunsparce 2, Slowking 2, remaining ten labels 1 each), and the first twelve chronological rows have 8 distinct deck labels. Validate every date as a real ISO date within 2026-01-01 through 2026-12-31 inclusive.
  - Parse the year-in-numbers table and assert its aggregate values equal the appendix-derived totals. Assert every markdown link target in the article begins with `https://`.
  - Parse the Hedrick Top 8 table and assert four rows with placements 1st, 6th, 1st, 1st for Regional Los Angeles, Regional Indianapolis, World Championships 2026, and Regional Puebla, all deck Dragapult, and assert their event links point to tournament IDs 558, 559, 515, and 583 in order.
  - Assert the article includes all required section headings, the body before `## Method and sources` is 1,500 to 2,000 words, the prose contains Dragapult 55 and Dragapult Dusknoir 29 Top 8 counts with a Limitless source link, and the body contains no runtime fetch/import markers.
- Update any existing article/content tests only if they enumerate the article directory count explicitly; `docs/INDEX.md` is the known count.

## Data and interface shapes

```ts
export interface StatProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  readonly detail?: string;
  readonly label: string;
  readonly value: string;
}

export interface StatGridProps extends React.HTMLAttributes<HTMLDListElement> {
  readonly children: React.ReactNode;
}
```

- `Stat`/`StatGrid` are presentational only; no data fetching, context, or global state.
- `MDXComponents` becomes a named export from `apps/web/app/features/articles/mdx-components.tsx`; its shape remains the markdown-to-jsx `overrides` object consumed by `articles.$slug.tsx` and the content test.
- No Effect service, schema, Firestore, BigQuery, or HTTP API changes.

## Test cases

1. `Stat` renders label, value, and optional detail with `<dt>`/`<dd>` semantics and expected token classes; asserts wrapper, label, value, detail elements exist and `detail` is absent when omitted or blank.
2. `Stat` returns null for blank `label` or blank `value`; asserts no rendered output.
3. `StatGrid` renders a `<dl>` with default responsive grid classes including `not-prose` and merges caller `className`.
4. `Stat` merges caller `className` without dropping default card classes.
5. `Stat.stories.tsx` defines the Storybook story for the grid and detail example; story typecheck/build succeeds.
6. Workshop game review imports shared `Stat`/`StatGrid`; no local `function Stat` remains, and web typecheck/tests pass.
7. Article frontmatter matches exact title/category/description/publishedAt values.
8. Article renders through shared `MDXComponents` with all four Stat labels/values, exact `Player of the Year` Callout title and body sentence, the `KQ-32rHXKM8` YouTube embed URL/title, the StatGrid `<dl>` with `not-prose`, every `<table>` inside a `my-6 w-full overflow-x-auto` wrapper, and no shared `table` override; article route imports shared `MDXComponents`, passes it as overrides, and has no local override object; fails if `<StatGrid>` children become multiline and drop, Callout copy changes, a table wrapper is missing, or route/test overrides diverge.
9. Article event table has 37 rows, unique matching Event-cell and Limitless URLs, valid dates in 2026, correct player sum, 19 host countries, 34 distinct winners with only Hedrick 3 and Matricardi 2 repeating, complete rank-1 deck distribution, and first-twelve distinct deck count 8; year-in-numbers table matches appendix totals; every markdown link is absolute https; Hedrick Top 8 table has the four exact rows with correct tournament links; body before `## Method and sources` is 1,500 to 2,000 words and includes the 55/29 Top 8 counts with a Limitless source link; fails if any aggregate, citation table value, prose claim, date, link, or required section drifts.

## Verification commands

From the worktree root:

- `pnpm --filter @pokedojo/ui test` (expected: existing 27 files/92 tests plus new Stat test pass)
- `pnpm --filter @pokedojo/ui typecheck`
- `pnpm --filter @pokedojo/ui lint`
- `pnpm --filter @pokedojo/ui build-storybook` (expected build succeeds with the Stat/StatGrid story)
- `pnpm --filter web test` (expected: existing 99 files/832 tests plus new article test pass)
- `pnpm --filter web typecheck`
- `pnpm --filter web lint`
- `pnpm --filter web build`
- `rg -n "function Stat" apps/web/app/routes/toolbelt.workshop.\$deckId.\$gameId.tsx` returns no match.
- **Link audit:** extract every `https://` URL from `apps/web/app/content/articles/2026-pokemon-tcg-wrapped.mdx` (inline links, appendix event URLs, and YouTube watch/embed URLs) and check each with `curl -s -o /dev/null -w "%{http_code}"`; expected 200 for every URL, including all 37 Limitless tournament pages and the YouTube video/embed URL. Any 4xx/5xx fails the gate.
- **Discovery surfaces:** run the dev server and request `/articles`, `/`, and `/sitemap.xml`; expected `/articles` links `/articles/2026-pokemon-tcg-wrapped`, home includes the article as the latest published article, and sitemap contains `https://pokedojo.pro/articles/2026-pokemon-tcg-wrapped`. Request `/articles/2026-pokemon-tcg-wrapped`; expected 200 and rendered title, four stat cards, award sections, YouTube embed, and 37-row source appendix.
- **Responsive check:** in Playwright or browser devtools at 375px and 1280px viewport widths, assert `document.documentElement.scrollWidth <= window.innerWidth`, assert every rendered table in the new article has a parent wrapper with `overflow-x-auto` and the wrapper scrolls inside the viewport, and visually confirm the stat grid, tables, Callout, and YouTube embed have no page-level horizontal overflow. Open the appendix `<details>` before checking its table.
- **Post-deploy live check:** after merge/deploy, load `https://pokedojo.pro/articles/2026-pokemon-tcg-wrapped`; expected `curl -s -o /dev/null -w "%{http_code}"` returns 200 and the live page renders the four stat cards, `Player of the Year` Callout, Worlds YouTube embed, and 37-row appendix; also confirm `/sitemap.xml` contains the URL.

## Docs and generated updates

- Update `docs/INDEX.md:54` from `Articles (13 MDX files, full rendering)` to `Articles (15 MDX files, full rendering)`.
- No generated files, migrations, release notes, glossary, or ADR changes.

## Rollback and stop points

- Revert Slice 1 files together (UI Stat/StatGrid, exports, stories/tests, workshop route import and deletion of local `Stat`) if primitive or migration checks fail.
- Revert Slice 2 files independently (shared `mdx-components.tsx`, article route import deletion, new MDX article, content test, `docs/INDEX.md` count) if article rendering or data checks fail. Do not introduce a shared `table` override to fix article overflow; keep table wrappers scoped to the new MDX article.
- Stop and return to planning if markdown-to-jsx drops any Stat in the article render test, if Limitless Top 8 extraction disagrees with the event list winner/player counts, or if a new route/data contract appears necessary.

## Revision: review round 1 fixes

- F1: Slowking citation points to its actual wins (`/584`, `/586`), not Melbourne `/550`.
- F2: 2027 outlook correctly attributes Basic Box, Dragapult, Slowking, and Frankfurt's Alakazam Dusknoir winner.
- F3: first twelve events are eight distinct winning deck labels.
- F4: report only the required Dragapult 55 / Dragapult Dusknoir 29 Top 8 counts with a Limitless source link; omit extra unlinked Top 8 counts.
- F5: `StatGrid` default classes include `not-prose` so article prose typography does not affect cards.
- F8/F10/F11: content test covers full aggregates, table values, valid dates/range, matching event/Hedrick links, absolute https links, and route shared-override wiring.
- Review round 2 T1/T2: content test derives and pins the eight-deck sentence, Slowking and deck-label citation links to appendix winners, fall-outlook attributions, and scans every rendered `href`/`src` for `https://`.

## Polish follow-up

- Add article spacing around the stat grid (`StatGrid className="my-8"`) and the Player of the Year Callout (`Callout className="not-prose my-6"`).
- Link every appendix winning deck to its winner's exact Limitless decklist (`https://limitlesstcg.com/decks/list/<id>`), verified by the list page's "Decklist played by" entry for that event and winner. Link Hedrick's Top 8 decklists, award winners' decklists, and prose deck labels to the same verified decklist URLs. The shared Dragapult list at `/decks/list/29678` is used by three winners (Louisville, Puebla, Buenos Aires), so 37 rows use 35 unique decklist URLs.
- Add season depth data: a Distinct winning deck labels row (20), plus Top 8 player breadth (237 players, Brent Tonisson five Top 8s without a title, Tord Reklev four without a win) and event size extremes (EUIC London 4,010; Special Event Auckland 80).
- Content tests cover spacing classes, 37 exact decklist URLs with 35 unique, per-event decklist URL mapping, no `/tournaments/<id>/decklists` fallback paths, accurate decklist link labels (`winning list` for first places, `Decklist` for Hedrick's 6th-place Indianapolis row), no stale `event decklists` label, deck-label prose links resolving to matching decklist/tournament rows, the new table row, and the extra prose data.
- Clarify the intro says calendar year, not a single championship season, covering the close of the 2026 season and early 2027-season majors played in fall 2026.
- Add continuous decorative `ConfettiRain` canvas to the article via MDX, fixed and pointer-events-none, respecting prefers-reduced-motion and pausing when the tab is hidden.

## Open gaps

None.
