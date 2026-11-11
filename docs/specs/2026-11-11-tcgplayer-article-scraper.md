# Technical Spec — TCGplayer article scraper for the Content SPA

**Date:** 2026-11-11 · **Status:** Approved · **Scope:** `apps/ingest/src/tcgplayer`, `apps/ingest/src/sources`
**Related:** `docs/agents/data-sources.md`, `docs/specs/2026-08-10-matchup-dossier.md`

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
- Discovery selects `[data-testid='OnEnterNavigateCard__BaseLink']`, resolves
  the enclosing `GridCard__GridArticleCard`, and reads title/author/date from
  the card's `GridCard__GridArticleCard__*` test ids (with the previous
  generic selectors as fallbacks).
- Article URL is `${BASE_URL}/content/article/${slug}/${uuid}/`.
- `SKIP_TITLE_PATTERNS` gains `/price\s+drops?/i`.
- `extractArticleBody` prefers `[data-testid='ArticlePageGrid__ArticleBody']`
  and reads the author from `ArticlePageGrid__AuthorBioSmall__author-name`,
  falling back to the existing `<article>`/class heuristics.

### 2. `apps/ingest/src/sources/tcgplayer-article-source.ts`

- `LISTING_URL` points at the canonical `www` listing (no redirect).
- Discovery waits for `[data-testid='GridCard__GridArticleCard']`.
- The metadata-derived article URL remains authoritative; the fallback URL uses
  the `www` content path.

### 3. Tests

- `tcgplayer/__tests__/scraper.test.ts` fixtures use the new DOM; assert URL
  shape, author/date extraction, price-article skip, and body/byline extraction.
- `sources/tcgplayer-article-source.test.ts` asserts the discover call uses the
  new listing URL/selector and maps cards to work units.

## Verification

- `pnpm --filter @pokedojo/ingest test -- tcgplayer`
- `pnpm lint && pnpm typecheck`
- Local live check: scrape the live listing with the real browser context,
  parse it with `parseArticleListing`, and confirm a non-zero article count.
- After deploy: `pnpm ops status` shows `tcgplayer-articles` healthy and the
  next scheduled run writes rows.
