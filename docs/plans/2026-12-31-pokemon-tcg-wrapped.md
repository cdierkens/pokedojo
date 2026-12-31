---
title: 2026 Pokémon TCG Wrapped article
status: active
date: 2026-12-31
---

# 2026 Pokémon TCG Wrapped article

## Ticket

- **Ticket:** [#637](https://github.com/cdierkens/pokedojo/issues/637) — `feat(web): publish 2026 Pokémon TCG Wrapped article`
- **Problem:** PokeDojo has no year-end editorial piece for the 2026 professional Pokémon TCG season. Existing articles cover individual events and guides, so there is no shareable recap of the year's majors, top players, deck trends, and Worlds story.
- **Intended outcome:** Publish a static MDX article, "2026 Pokemon TCG Wrapped," on `pokedojo.pro/articles` that gives a data-backed Wrapped-style recap of the 2026 pro season and fits the existing article system.
- **Done criteria:** One MDX article under `apps/web/app/content/articles/`, a reusable stat-card primitive added to `@pokedojo/ui` with a story and tests and adopted by the existing workshop game review, every stat/award linked to a verified source, mobile and desktop rendering, passing web checks, and a live article URL after deploy.
- **Source artifact:** None (direct ticket).
- **Worktree:** branch `feat/637-pokemon-tcg-wrapped` at `.worktrees/feat-637-pokemon-tcg-wrapped`.

## Scope and non-goals

### Scope

- Add `Stat` and `StatGrid` primitives to `packages/ui` and export them from `@pokedojo/ui`. Include a Storybook story, unit tests, semantic tokens, and accessible markup.
- Migrate the route-local `Stat` and its 2/4-column grid in `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx` to the shared primitives so the repo has one stat-card implementation.
- Expose `Stat`, `StatGrid`, and the existing `Callout` primitive to article MDX through a shared MDX components module imported by both the article route and the article rendering test.
- Publish `apps/web/app/content/articles/2026-pokemon-tcg-wrapped.mdx` with the approved Wrapped outline, metadata, per-event source table, and Method and sources section.
- Add an article content test that renders the MDX through the shared overrides and checks internal consistency of the event table and aggregate stats.

### Non-goals

- No new route, loader contract, API endpoint, database collection, or runtime data fetching.
- No interactive charts, animations, scroll effects, or personalized reader Wrapped.
- No changes to the newsletter, email templates, or ingest pipeline.
- No new award-card component: reuse `Callout`.
- No editorial changes to existing articles or the worlds recap; the route-local `Stat` migration is the only existing-screen change.

## Behavior and systems model

### Actors and flow

- **Reader:** opens `/articles/2026-pokemon-tcg-wrapped`, scans the stat grid, event table, and award sections, and follows links to Limitless tournament pages and existing PokeDojo coverage.
- **Article loader:** reads the MDX file through `parseArticleFile()` in `apps/web/app/routes/articles.$slug.tsx`, validates frontmatter with `ArticleFrontmatterSchema`, resolves any card references through `CardSearch`, and renders markdown plus MDX component overrides.
- **Discovery surfaces:** `articles._index.tsx` lists the file automatically from `app/content/articles`, `sitemap[.]xml.ts` adds the URL automatically, and `home-articles` can surface it by `publishedAt`.
- **Workshop game review:** imports the shared `Stat`/`StatGrid` instead of its local `Stat` helper; no data flow changes.

### States and failure paths

- `StatGrid` renders a responsive `<dl>` on semantic token surfaces. `Stat` renders a term and value card with optional detail; missing optional detail renders nothing. Blank required label or value returns null rather than an empty card.
- `Stat` uses the existing workshop card styling as its default so the migration is visually neutral: rounded raised surface, uppercase label, bold value, optional detail in secondary text. Callers can merge utility classes through `className`.
- Article MDX is static content. Existing 404 handling applies to unknown slugs; existing frontmatter defaults and error boundaries remain unchanged. The new MDX component overrides add no async state, loading state, or error UI.
- **MDX authoring contract for `StatGrid`:** markdown-to-jsx 9.8.0 drops all but the first nested child when `<Stat>` tags are placed on separate lines inside `<StatGrid>`, and blank-line separated children render outside the grid. The supported authoring form is a single-line `<StatGrid>` containing all `<Stat />` tags on one line. A content test renders the article through the same `Markdown` component and overrides and asserts every `<Stat label="..." value="..." />` in the MDX appears in the rendered HTML. The article must use that single-line form; stop if a future MDX parser change alters the behavior.
- External links fail only in the reader's browser; no application state depends on them. Every numeric claim in the article links to the corresponding Limitless page or repo article.
- If Limitless data cannot be verified for an event or statistic, the article omits that claim rather than estimating it.

### Data collection boundary

Limitless is the authoring source of truth, not a runtime dependency.

- **Official list URL:** `https://limitlesstcg.com/tournaments?type=regional,international,worlds,special&format=standard`, pages 1 and 2 (the unfiltered `time=all` list is paginated and fresh-fetched on 2026-12-31). It yields **37 calendar-2026 official events**.
- **Standings scope:** parse only ranks 1 through 8 from each tournament page using `tr[data-rank][data-name][data-deck]`. Limitless tournament HTML may expose only a truncated deeper field (for example 516 of 2,876 rows at Las Vegas, 143 rows at Worlds), so no metric uses rows beyond rank 8. For Worlds Senior and Junior champions, read rank 1 from `/tournaments/515/SR` and `/tournaments/515/JR`.
- **Top 8 definition:** "Top 8" means placements 1 through 8 on each official tournament page. Do not claim complete standings or all-ranked-player counts.
- **Calendar window:** events dated 2026-01-01 through 2026-12-31 inclusive; the last listed event is Regional Las Vegas on 2026-12-03.
- **BigQuery reconciliation:** the `source="limitless"` `content_type="tournament_result"` query currently returns 34 rows for 2026, of which 30 are official events starting 2026-02-28 (Seattle) and 4 are `TOURNAMENT OF DOOM` rows with no official event metadata. Those 4 are excluded. Limitless list pages 1-2 include 8 events before 2026-03-01 (Toronto 01-17, Auckland/Mérida/Birmingham 01-24, Santiago/Sydney 02-07, EUIC 02-13, Seattle 02-28); 7 are absent from BigQuery. 30 official BQ rows plus those 7 missing events reconcile to 37.
- **Host countries metric:** "host countries" means the 19 distinct event host countries from the Limitless list-row `data-country` values. It is not the players' nationalities, which have 33 distinct country codes across the Top 8 rows.
- **Durable citations:** the article includes an appendix table of all 37 events (date, event, host country, players, winner, winning deck, Limitless URL) inside `<details>`. Aggregate stats derive from this table, so every event is individually linked even after the Limitless list pages shift. The article states the fetch date, list URL, filter, and event cutoff in Method and sources.
- **Reproducibility check:** the article content test parses the MDX event table and verifies internal consistency from that table only: 37 event rows, unique event URLs, total player entries equals 67,973, distinct event host countries equals 19, and first-place counts match the Player of the Year section. No fallback derivation from tournament pages is used. The test is a static content check, not a live network fetch.

## Approach and tradeoffs

Chosen approach: ship a self-contained static MDX article with one small reusable presentation primitive pair and expose it to article MDX. This fits the existing article system: files in `app/content/articles` become routes without code changes, tables and headings already render well, and `Callout`, `Card`, `CardStrip`, `YouTube`, and `Figure` are already mapped into article prose. The only missing visual piece for a Wrapped-style page is compact numeric stat cards, which are broadly useful and belong in `packages/ui`. The existing workshop game review already hand-rolls the same card, so the new primitive replaces that duplicate instead of adding a second one.

Main tradeoff: adding shared primitives and migrating the workshop game review widens the change beyond one MDX file, but gives the article a distinct visual rhythm, avoids duplicate `Stat` components, and makes future summary surfaces consistent. Keeping data collection offline avoids a runtime dependency on Limitless and keeps the article fast and cacheable.

## Decisions

Human decisions:

- **Period:** calendar year 2026, including Worlds 2026 and the early 2027-season majors played in September through December 2026.
- **Event scope:** official Limitless events only, covering Regionals, Internationals, Worlds, and Special Events. Masters is the main lens; Senior and Junior Worlds champions get a short line.
- **Awards:** explicit criteria for data awards; Player of the Year is most first-place finishes with Top 8s as tiebreak; Deck of the Year is most first-place finishes using Limitless deck labels with Top 8s as tiebreak; Moment of the Year is one clearly labeled editorial pick with a video link.
- **Presentation:** build a reusable primitive in `packages/ui` with the feature instead of using plain MDX only. Reuse existing `Callout` for editorial award notes rather than adding an `AwardCard`.
- **Metadata:** title `2026 Pokemon TCG Wrapped`, slug `2026-pokemon-tcg-wrapped`, category `Year in Review`, published `2026-12-31`.
- **Outline:** intro plus stat grid, "The year in numbers" table, Player of the Year, Deck of the Year, meta shift, Moment of the Year with a `YouTube` embed, 2027 outlook, and Method and sources. Target length 1,500 to 2,000 words.
- **Moment pick:** Andrew Hedrick's Worlds final win, unless changed during drafting.

Agent decisions recorded for visibility:

- **Primitive names and shape:** `Stat` and `StatGrid` in `packages/ui`, with semantic `<dl>` markup, token classes, and default styling matching the workshop game review cards.
- **Workshop migration:** migrate the existing local `Stat` and 2/4-column grid in the game review route to the shared primitives in Slice 1; do not leave a duplicate local component.
- **Shared MDX overrides:** extract `MDXComponents` and its article-local helper components from `apps/web/app/routes/articles.$slug.tsx` into `apps/web/app/features/articles/mdx-components.tsx`, import it in the route, and import the same object in the article rendering test so route wiring cannot drift from the test.
- **Data pipeline:** use a throwaway local extraction script or direct curl/parse commands during authoring; do not commit a data pipeline or rely on runtime fetches. The committed article event table is the durable fact ledger.
- **Host countries metric:** report event host countries from the Limitless list rows, not player nationality counts from standings.
- **Citation style:** use inline markdown links and the per-event table; do not add a new citation component.
- **Event facts for planning:** 37 official events, 19 event host countries, 67,973 player entries, Andrew Hedrick 3 first-place finishes, Matias Matricardi 2, all other winners 1 each, 34 distinct champions. The article must still re-derive these from its final event table rather than copying planning notes.

## Rejected alternatives

- **Runtime Limitless fetch or new data store:** rejected because it adds a runtime dependency, caching, and failure handling for a one-time year-end article.
- **One-off component in `apps/web` only:** rejected by the repo primitive-first rule; stat cards are useful in future articles, release notes, and summary surfaces, and the workshop route already needs one.
- **A new `AwardCard` component:** rejected because `Callout` plus headings handles the editorial award blocks without expanding the primitive surface.
- **Plain MDX tables only:** rejected because the Wrapped format benefits from scannable stat cards and the user asked to build the missing shared primitive with the feature.
- **2026 championship season only:** rejected because the article is a calendar-year Wrapped and fall majors already happened in 2026.
- **Community and League Cup events:** rejected because official Limitless events have consistent standings, player counts, and citable pages.
- **Nested multiline `<Stat>` children in MDX:** rejected because markdown-to-jsx 9.8.0 drops them; use the single-line contract or a different parser integration.

## Repo facts

- Article MDX files live in `apps/web/app/content/articles/` and are parsed by `parseArticleFile()` in `apps/web/app/lib/frontmatter.ts`; frontmatter defaults and schema are defined there.
- `/articles` discovers files from `apps/web/app/routes/articles._index.tsx`; `/articles/:slug` loads them through `apps/web/app/routes/articles.$slug.tsx`; sitemap discovery is in `apps/web/app/routes/sitemap[.]xml.ts`; home selection is in `apps/web/app/features/home/home-articles.ts`.
- Existing article MDX mappings in `apps/web/app/routes/articles.$slug.tsx` include markdown, `Card`, `CardStrip`, `Figure`, `YouTube`, `LogicNode`, headings, links, and paragraphs. `blockquote` maps to `Callout` with a fixed "Strategy Note" title.
- `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx:62-73` renders four route-local `<Stat>` cards in a `grid-cols-2 md:grid-cols-4 gap-4` grid; lines 175-182 define that local `Stat` with `rounded-xl border border-border/50 bg-surface-raised p-4`, uppercase label, and bold value. The route has no dedicated test file, so migration is covered by UI tests plus web typecheck/test/route smoke.
- `packages/ui/src/index.ts` exports components from `packages/ui/src/components/`. Existing primitives include `Panel`, `Callout`, `Badge`, `Typography`, and `TextLink`. `Panel.tsx`, `Callout.tsx`, and `Badge.tsx` use semantic tokens only; `Panel.test.tsx` and `Panel.stories.tsx` establish the test and Storybook pattern.
- `docs/agents/ui-guidelines.md` requires new primitives to live in `packages/ui` with a Storybook story and test; tokens only; no raw colors.
- `apps/web/app/content/articles/` currently contains **14** `.mdx` files, while `docs/INDEX.md:54` is already stale and says `Articles (13 MDX files, full rendering)`. Adding the wrapped article makes 15; `docs/INDEX.md:269-271` requires status maintenance.
- Existing article `apps/web/app/content/articles/worlds-2026-tcg-recap.mdx` has the 2026 Worlds streamed-match results and Andrew Hedrick's 2-0 Masters final win. `n-s-zoroark-ex-deck-guide.mdx` shows the Card/DeckList/YouTube/table conventions.
- `apps/ingest/src/sources/limitless-tournament-source.ts` scrapes official Limitless events and writes `metadata` with `event_type`, `name`, `player_count`, `source_url`, `top_cut`, and `winner` to BigQuery; its scraper only reads up to 8 rows from each tournament page.
- On 2026-12-31, Limitless official tournament list pages 1 and 2 contain 37 events in calendar 2026. BigQuery has 30 official 2026 rows starting 2026-02-28 plus 4 out-of-scope `TOURNAMENT OF DOOM` rows. Limitless tournament pages expose `data-rank` rows for at least Top 8; deeper HTML is truncated or JS-rendered, so only ranks 1-8 are used.
- Known verified counts from the 37-event list: 37 official events, 19 event host countries from list-row `data-country`, 67,973 player entries, Andrew Hedrick 3 first-place finishes, Matias Matricardi 2, no other repeat winners, 34 distinct champions. These are input facts, not final article copy.
- Current test baseline before changes, measured in this worktree: `pnpm --filter web test` passed 99 files / 832 tests; `pnpm --filter @pokedojo/ui test` passed 27 files / 92 tests.

## Planning lenses

- **Lenses:** UI lens triggered by adding `Stat`/`StatGrid`, migrating the workshop game review cards, exposing `Callout` to article MDX, and rendering a new article page. API lens not selected because no route/loader/action contract changes; data lens not selected because no schema, persistence, or pipeline changes.
- **Reused pieces:**
  - `packages/ui/src/components/Panel.tsx`, `Badge.tsx`, `Callout.tsx`, `Typography.tsx`: existing token/surface/typography conventions reused for the new components.
  - `packages/ui/src/components/Panel.stories.tsx` and `Panel.test.tsx`: pattern for the new Storybook story and unit test.
  - `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`: existing local `Stat` and `StatGrid` layout migrated onto the shared primitives; preserves current game review visual styling.
  - `apps/web/app/routes/articles.$slug.tsx`: existing `MDXComponents` override map and article loader; extract the override map and its helper components into `apps/web/app/features/articles/mdx-components.tsx`, extend it with `Stat`, `StatGrid`, and `Callout`, and import it from both the route and the article rendering test.
  - `apps/web/app/features/articles/YouTubeEmbed.tsx`, `ArticleFigure.tsx`, and `article-figures.test.ts`: existing article media patterns and article-content test pattern reused.
  - `apps/web/app/content/articles/worlds-2026-tcg-recap.mdx`: source of Worlds 2026 match facts and video links.
- **Missing shared pieces:** `Stat` and `StatGrid` in `packages/ui`, delivered in Slice 1 before the article consumes them; the workshop route migration in Slice 1 validates the shared contract against a live consumer. No shared API or data pieces are missing.

## Slices

### Slice 1: Add reusable stat-card primitives and adopt them in workshop game review

- **Value:** Article pages and the workshop game review share one token-safe stat-card implementation; future summary surfaces can reuse it without hand-rolling cards.
- **Scope:** Add `packages/ui/src/components/Stat.tsx` and `StatGrid` (same module or separate files consistent with existing conventions), export from `packages/ui/src/index.ts`, add `Stat.stories.tsx` and `Stat.test.tsx` or equivalent. Define props for label, value, optional detail, and className; responsive grid behavior matching the existing workshop layout; render `<dl>`/`<dt>`/`<dd>` semantics and semantic token classes only. Update `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx` to import `Stat` and `StatGrid` from `@pokedojo/ui`, replace the local grid wrapper and delete the local `Stat` function.
- **Behavior and failure paths:** Missing optional detail renders no detail line; blank required label or value renders nothing; extra caller classes merge; no raw controls, no loading/error states needed.
- **Acceptance criteria:** `Stat` and `StatGrid` render labels, values, optional detail, accessible term/description semantics, responsive token classes, and the default workshop styling; blank required values render nothing; Storybook story compiles; unit tests cover default, detail, blank input, and class merging; workshop game review uses the shared components with no local `Stat` definition and existing web tests/typecheck pass.
- **Verification:** `pnpm --filter @pokedojo/ui test`; `pnpm --filter @pokedojo/ui typecheck`; `pnpm --filter @pokedojo/ui lint`; `pnpm --filter web test`; `pnpm --filter web typecheck`; Storybook build or story typecheck as the repo's normal check allows.
- **Docs updates:** Component story added. Update `docs/agents/ui-guidelines.md` primitive inventory only if non-control display primitives are being added there (currently `Panel`/`Typography` are not listed, so no inventory row required).
- **Depends on:** Nothing.
- **Rollback or stop:** Revert the component and route migration together; article work does not begin until the shared primitive exports and workshop migration are green.

### Slice 2: Publish the 2026 Wrapped article and expose MDX stat components

- **Value:** Readers get a shareable year-end Wrapped article with verified numbers, awards, Worlds video, stable per-event citations, and an explicit method.
- **Scope:** Extract `MDXComponents` and its article-local helpers from `apps/web/app/routes/articles.$slug.tsx` into `apps/web/app/features/articles/mdx-components.tsx`; import that shared map in the route and add `Stat`, `StatGrid`, and `Callout` to it. Fetch/parse Limitless official list pages 1-2 and ranks 1-8 from all 37 tournament pages; record the extraction date, filter, list URL, and per-event facts; cross-check BigQuery official rows where available. Write `apps/web/app/content/articles/2026-pokemon-tcg-wrapped.mdx` with metadata `title: "2026 Pokemon TCG Wrapped"`, `category: "Year in Review"`, `description`, and `publishedAt: "2026-12-31"`. Use the single-line `<StatGrid>...</StatGrid>` authoring form.
- **Content structure:** Intro with `StatGrid` stats; "The year in numbers" table; Player of the Year with Andrew Hedrick's 3-win case and Top 8 table; Deck of the Year with rank-1 deck label counts and Top 8 appearances; meta shift narrative with linked Limitless examples; Moment of the Year with the Worlds final `YouTube` embed and existing article link; 2027 outlook; Method and sources with event scope, award criteria, extraction date, list URL, and the `<details>` appendix table of all 37 events with date, event, host country, player count, winner, winning deck, and direct Limitless URL. Include Senior and Junior Worlds champions briefly.
- **Fact-check gate:** Every numeric claim traces to the article event table and its Limitless URL, or a repo article sentence with a linked source. No claims of unique players from summed player entries; label the total as player entries. Only Top 8 ranks are used; no full-standings claims. Event host country is the only country metric. If a planned metric cannot be verified from the parsed top-8 pages, omit it rather than rounding or guessing. Verify all links return 200 where practical.
- **Acceptance criteria:** Article renders on `/articles/2026-pokemon-tcg-wrapped` in local tests/dev; frontmatter parses; the route and content test import the same `MDXComponents` object; every `<Stat>` in the MDX renders in the same Markdown override pipeline; mobile and desktop layouts have no horizontal overflow; the event table has 37 rows with unique Limitless URLs, host countries, and totals matching the stat grid and award sections; existing article index/home helpers include the article by `publishedAt`; sitemap includes the slug; no runtime Limitless calls.
- **Verification:** Add `apps/web/app/features/articles/pokemon-tcg-wrapped.test.ts` importing the shared `MDXComponents` and covering frontmatter, the MDX rendering contract (renders all `<Stat>` labels/values), event table row count, unique URLs, host country count, total player entries, winner counts, and top-deck counts. Run `pnpm --filter web test`; `pnpm --filter web typecheck`; `pnpm --filter web lint`; `pnpm build` or targeted web build; dev-server route smoke for the new slug; link/content audit; after deploy, load the live article URL and check rendered stat cards and video.
- **Docs updates:** Update `docs/INDEX.md:54` article count from the stale `13 MDX files` to `15 MDX files` (14 existing files plus the new article). No durable glossary term or ADR required. Keep working extraction scripts outside the repo.
- **Depends on:** Slice 1.
- **Rollback or stop:** Revert the article file, the content test, and the MDX override change independently; Slice 1 can remain if the article is held back. Stop if source extraction disagrees with BigQuery on an event's winner, player count, or Top 8 and cannot be resolved from the Limitless page, or if markdown-to-jsx renders fewer `Stat` cards than the MDX declares.

## Risks and stop points

- **Data mismatch between Limitless pages and BQ:** BQ lacks seven January/February events, starts at Seattle on 2026-02-28, and has four out-of-scope `TOURNAMENT OF DOOM` rows. Reconcile to 37 from the Limitless list pages and record the exact filter/date in the fact ledger and article.
- **Truncated Limitless standings:** tournament pages expose at least Top 8 but not all ranked players. Use only ranks 1-8; never claim full standings or total-ranked counts.
- **Deck label grouping:** Limitless winner deck labels may split variants (for example Dragapult vs Dragapult Dusknoir). Count rank-1 labels verbatim and state any grouping rule in Method and sources; compare Top 8 appearances by exact label as tiebreak or note the split.
- **MDX parser dropping Stat children:** markdown-to-jsx 9.8.0 drops multiline nested `<Stat>` children before component overrides run. Use the single-line `<StatGrid>` contract and enforce it with the article render test; if that fails, stop and change the component/authoring contract instead of shipping a partial grid.
- **Primitive scope creep / duplicate component:** Keep `Stat`/`StatGrid` presentational and generic; migrate the workshop route local `Stat` in Slice 1 to avoid two components with the same name.
- **Date and event cutoff:** Use events played 2026-01-01 through 2026-12-31 inclusive; exclude 2027-dated events. Record the cutoff date and fetch date in Method and sources.
- **Host-country definition drift:** Use 19 event host countries from Limitless list-row `data-country`, not player nationality counts (33 distinct codes across Top 8 rows). Include the host-country column in the event table and test from that table only.
- **Shared MDX overrides:** Extract `MDXComponents` into `apps/web/app/features/articles/mdx-components.tsx` and import it from both the route and the article render test; keep route behavior unchanged for existing articles.
- **Stale docs count:** Update `docs/INDEX.md:54` from the stale 13 to 15 MDX files in Slice 2.

## Open questions

None.
