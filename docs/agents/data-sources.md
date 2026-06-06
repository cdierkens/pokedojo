# Data Sources Index

> **READ THIS FIRST** when you need content, strategy data, card data, or tournament info.
> You have MORE data than you think. Check here before scraping anything new.

## How to Access Data

### BigQuery (`pokedojo_ingest.raw_items`)
```bash
bq query --use_legacy_sql=false "SELECT title, category, source, metadata FROM pokedojo_ingest.raw_items WHERE source = 'X' LIMIT 10"
```
Contains: PokéBeach articles, Limitless meta/tournament data, YouTube video metadata, Reddit posts, Pokemon.com articles, TCGDex card data (38K+ cards).

### Firestore
The web app reads from Firestore collections. Seeded from packages/db.

### Local Files (already on disk)

| Path | What | Count |
|------|------|-------|
| `apps/ingest/data/guide/` | justinbasil deck-building guides | 32 files |
| `apps/ingest/data/resources/` | justinbasil format/rotation posts | 113 files |
| `apps/ingest/data/videos/` | Video descriptions (mostly PokéBeach podcast) | 398 files |
| `apps/ingest/data/strategy/` | Scraped strategy content (Reddit, PokéBeach, Pokemon.com) | ~30 files |
| `docs/research/pro-guides/` | tcgmasterguide deck archetypes + matchups | 14 files |

### Scraping Tools

| Tool | Command | When to Use |
|------|---------|-------------|
| Chrome + cookies | `pnpm --filter @pokedojo/ingest fetch:url <url>` | Sites that 403 on native fetch |
| Cookie contexts | `apps/ingest/data/contexts/{reddit,pokebeach,pokemon,twitter}.json` | Auto-loaded by fetch-url based on hostname |
| Context capture | `pnpm --filter @pokedojo/ingest context:capture <site>` | Save cookies for a new site |
| Native fetch | `web_fetch` tool | Limitless public pages, SixPrizes, RSS feeds |

## Source Status

See `docs/research/strategy-sources.md` for the full validated catalog of what's accessible and what's blocked.

## Pipeline Architecture

```
Discovery (homepage scrape / API) → Work (fetch full content) → BigQuery (raw_items table)
```

Source implementations live in `apps/ingest/src/sources/` and adapters in `apps/ingest/src/adapters/`.
