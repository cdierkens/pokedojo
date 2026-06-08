# TCGPlayer Infinite Articles — Implementation Plan

## Spec Reference
GitHub Issue #196 — TCGPlayer Infinite article source  
Listing: `https://infinite.tcgplayer.com/pokemon/articles` (SPA, browser required)  
Articles: `https://infinite.tcgplayer.com/article/{Slug}/{uuid}/`

---

## Task 1: Creating the TCGPlayer scraper module ⬜

**Files:** `apps/ingest/src/tcgplayer/scraper.ts` (new file)

## Task 2: Writing scraper unit tests ⬜

**Files:** `apps/ingest/src/tcgplayer/__tests__/scraper.test.ts` (new file)

## Task 3: Creating the TCGPlayer article source ⬜

**Files:** `apps/ingest/src/sources/tcgplayer-article-source.ts` (new file)

## Task 4: Registering source in main and adding infra ⬜

**Files:** `apps/ingest/src/main.ts`, `infra/ingest.ts`

## Task 5: Creating E2E test script ⬜

**Files:** `apps/ingest/src/scripts/test-tcgplayer-e2e.ts` (new file)

## Task 6: Updating data sources documentation ⬜

**Files:** `docs/agents/data-sources.md`
