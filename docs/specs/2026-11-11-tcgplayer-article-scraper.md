# Technical Spec — TCGplayer article scraper for the Content SPA

**Date:** 2026-11-11 · **Status:** Approved · **Scope:** `apps/ingest/src/tcgplayer`, `apps/ingest/src/sources`
**Related:** `docs/agents/data-sources.md`, `agent-patterns/adding-ingest-source.md`

## Problem Statement

`tcgplayer-articles` has failed every scheduled run since **2026-07-14**:

```
DiscoverError: Failed to discover TCGPlayer articles: Navigation to
https://infinite.tcgplayer.com/pokemon/articles failed:
page.waitForSelector: Timeout 30000ms exceeded.
  - waiting for locator('[data-testid=\'on-enter-navigate-card__base-link\']')
```

TCGplayer retired the old Infinite SPA and redirects the listing to
`https://www.tcgplayer.com/content/pokemon/articles/`, a Vue application with a
new DOM contract:

| What | Old | New |
|---|---|---|
| Listing URL | `infinite.tcgplayer.com/pokemon/articles` | `www.tcgplayer.com/content/pokemon/articles/` |
| Card link test id | `on-enter-navigate-card__base-link` | `OnEnterNavigateCard__BaseLink` |
| Card container | (implicit parent) | `GridCard__GridArticleCard` |
| Title | `[data-testid*=title]` | `GridCard__GridArticleCard__title` |
| Author | `[data-testid*=author]` | `GridCard__GridArticleCard__author` |
| Date | `[data-testid*=date]` | `GridCard__GridArticleCard__date` |
| Article URL | `infinite.tcgplayer.com/article/{slug}/{uuid}/` | `www.tcgplayer.com/content/article/{slug}/{uuid}/` |
| Article body | `<article>` + class heuristics | `ArticlePageGrid__ArticleBody` |
| Byline | `[class*=author]` | `ArticlePageGrid__AuthorBioSmall__author-name` |

The listing still yields `/content/article/{slug}/{uuid}/` links, so discovery
parsing stays cheerio-only; only the selectors, base URL, and article URL
shape change.

## Goals

1. Restore discovery and article extraction against the live Content SPA.
2. Keep parsing pure: fixtures and unit tests pin the DOM contract; the source
   still performs one browser scrape per page.
3. Stop treating price round-ups ("Biggest Price Drops …") as strategy content.

## Non-goals

- Replacing browser scraping with TCGplayer's internal API.
- Changing BigQuery row identity (`tcgplayer:article:{uuid}` is unchanged).
- Scheduling or repairing `limitless-matchups`.

## Solution

### 1. `apps/ingest/src/tcgplayer/scraper.ts`

- `BASE_URL = "https://www.tcgplayer.com"`.
- `CARD_CONTAINER_SELECTOR` is exported once and used by both the source's
  `waitForSelector` and the parser, so the two cannot drift apart.
- Discovery walks every `GridCard__GridArticleCard` container, then picks the
  first link inside it whose `href` matches `/content/article/`. (The SPA nests
  anchors and can render more than one router link per card.) The legacy
  `on-enter-navigate-card__base-link` test id stays as a second link selector
  only; there is no separate legacy markup path, because the only caller waits
  on the card container first.
- Title comes from `GridCard__GridArticleCard__title`, with generic
  `[data-testid*=title]` then `h2, h3` fallbacks. `.first()` is used throughout
  so a card with extra markup cannot concatenate several titles.
- Author is read from the `__author` marker; when the marker is empty the name
  sits beside it, so the parser reads `.author-name` inside the enclosing
  `.martech-author`, then the container's text **with date/time nodes
  removed**. That keeps the read bounded instead of folding
  `"Natalie MillarNov 11, 2026"` into the author.
- Article URL is `${BASE_URL}/content/article/${slug}/${uuid}/`.
- `SKIP_TITLE_PATTERNS` gains `/price\s+drops?/i`.
- `parseDateText` parses the bare `"Nov 11, 2026"` listing date as **UTC** and
  returns `undefined` when the card has no parseable date. It never fabricates
  today's date, which would change `published_at` on every run.
- `extractArticleBody` prefers `[data-testid='ArticlePageGrid__ArticleBody']`
  and reads the author from `ArticlePageGrid__AuthorBioSmall__author-name`,
  falling back to the existing `<article>`/class heuristics.

### 2. `apps/ingest/src/sources/tcgplayer-article-source.ts`

- `LISTING_URL` points at the canonical `www` listing (no redirect).
- Discovery waits for the shared `CARD_CONTAINER_SELECTOR`.
- The metadata-derived article URL is authoritative. A work unit without one
  fails with `WorkError` (the old bare `/content/article/<uuid>` fallback is not
  a route the SPA serves, so a silently substituted URL only produced a wasted
  scrape).
- A missing date writes `published_at: null` with a logged warning, preserving
  the append-only identity (`tcgplayer:article:{uuid}`) instead of inventing a
  date.

### 3. Tests

- `tcgplayer/__tests__/scraper.test.ts` fixtures use the new DOM; assert URL
  shape, author/date extraction (including an author/date sibling and a
  date-less card), price-article skip, and body/byline extraction. The date test
  must pass under `TZ=Pacific/Auckland`, which is how the UTC fix is pinned.
- `sources/tcgplayer-article-source.test.ts` asserts the discover call uses the
  new listing URL and the shared container selector, and that `work` fails on a
  missing URL and writes `published_at: null` on a missing date.

## Verification

- `pnpm --filter @pokedojo/ingest test -- tcgplayer`
- `TZ=Pacific/Auckland pnpm --filter @pokedojo/ingest test -- tcgplayer` (UTC
  date parsing is the point of this run)
- `pnpm lint && pnpm typecheck`
- Local live check: scrape the live listing with the real browser context,
  parse it with `parseArticleListing`, and confirm a non-zero article count.
- After deploy: `pnpm ops status` shows `tcgplayer-articles` healthy and the
  next scheduled run writes rows.
