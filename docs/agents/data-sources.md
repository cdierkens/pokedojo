# Data Sources Index

> **READ THIS FIRST** when you need to INGEST content, or run one-off analytical queries over raw data.
> If you need to **READ** card/tournament/scenario/glossary data in a CLI, web loader, transformer, or agent tool → **see `agent-patterns/reading-data.md` instead.**

## Golden Rules

There are **two** rules, not one, because BigQuery and Firestore have different jobs:

1. **BigQuery is the canonical store for raw ingested data.** All source content lives in `pokedojo_ingest.raw_items`. Don't scrape URLs to local files; don't create parallel data directories.
2. **Firestore is the read model that apps consume.** BQ raw rows are projected into typed Firestore collections by transformers in `apps/ingest/src/transform/`. **Application code (web, CLI, agent tools) reads from Firestore via Effect services — not from BigQuery directly.** See `agent-patterns/reading-data.md`.

## Do / Don't (write side)

- ❌ Do NOT scrape URLs and save to local `.txt`/`.html` files
- ❌ Do NOT create new `data/` directories for scraped content
- ❌ Do NOT store artifacts in the repo as a data store
- ✅ DO query BigQuery for existing data before assuming you need to fetch anything
- ✅ DO use an existing source pipeline (see Registered Sources below)
- ✅ DO add a new source if one doesn't exist (see `agent-patterns/adding-ingest-source.md`)

## Do / Don't (read side)

- ❌ Do NOT `new BigQuery()` outside `apps/ingest/**` for repeated reads
- ❌ Do NOT reimplement JSON row decoders (`asString`, `asNumber`) — the repos return typed values
- ✅ DO use `CardRepository`, `CardSearch`, `GlossaryQueries`, `DojoQueries`, etc. from `@pokedojo/db`
- ✅ DO add a new transformer + repo when a use case needs data that isn't projected yet
- ✅ One-off analytical scripts in `scripts/` may hit BQ directly (documented exception; see `reading-data.md`)

## Architecture: Sources → BQ → Adapters → Use Case

```
Sources (crawl external sites)
    ↓ writes raw_items
BigQuery (canonical store)
    ↓ read by
Adapters (shape data for a specific use case)
    ↓ produces
Newsletter / Grounding Context / Training Data / etc.
```

- **Sources** (`apps/ingest/src/sources/`) — Crawl external URLs, write structured rows to BQ
- **Adapters** (`apps/ingest/src/adapters/`) — Read from BQ or raw sources, produce use-case-specific shapes (e.g. `NewsletterItem`, grounding context for LLM prompts)
- **Transforms** (`apps/ingest/src/transform/`) — Multi-pass pipelines that process BQ data through LLM passes (e.g. decision-trainer)

## How to Access Data

### BigQuery (`pokedojo_ingest.raw_items`)
```bash
# See what sources and categories exist
bq query --use_legacy_sql=false \
  "SELECT source, category, COUNT(*) as cnt FROM pokedojo_ingest.raw_items GROUP BY 1,2 ORDER BY 1,2"

# Query a specific source
bq query --use_legacy_sql=false \
  "SELECT title, url, category FROM pokedojo_ingest.raw_items WHERE source = 'pokemon-com' LIMIT 20"
```

### Firestore
The web app reads from Firestore collections (`cards`, `sets`, `scenarios`, `glossary`, etc.). Seeded from `packages/db`.

## Registered Sources (pipelines that write to BQ)

| Source ID | BQ `source` value | What It Crawls | Status |
|-----------|-------------------|----------------|--------|
| `limitless-tournaments` | `limitless` | Official tournament metadata | ENABLED |
| `limitless-decklists` | `limitless` | Decklists from official events | ENABLED |
| `limitless-meta` | `limitless` | Meta game archetype stats | ENABLED |
| `tcgdex` | `tcgdex` | Full card database (API) | ENABLED |
| `youtube-vods` | `youtube` | Tournament VOD videos | ENABLED |
| `youtube-community` | `youtube` | Community posts from channels | ENABLED |
| `decision-trainer` | N/A | Transform pipeline (BQ→Firestore) | ENABLED |
| `twitter` | `twitter` | Pokémon TCG Twitter/X posts | ENABLED |
| `pokemon-news` | `pokemon-com` | pokemon.com news/strategy articles | ENABLED |
| `reddit-posts` | `reddit` | r/pkmntcg subreddit posts | ENABLED |
| `pokebeach-articles` | `pokebeach` | PokeBeach.com articles | ENABLED |
| `pokegym-articles` | `pokegym` | PokeGym.net rulings, FAQs, news (RSS) | ENABLED |
| `tcgplayer-articles` | `tcgplayer` | TCGPlayer Infinite deck guides & strategy | ENABLED |
| `youtube-creators` | `youtube` | Uploads from fixed creator channels (AzulGG, OmniPoke, …) | ENABLED |
| `rss-feeds` | `rss` | Substack articles + podcast episodes (Celio's Network, Uncommon Energy, Meta Pod) | ENABLED |

Source implementations: `apps/ingest/src/sources/`

## Adapters (use-case readers)

| Adapter | Reads From | Produces | Used By |
|---------|-----------|----------|---------|
| `limitless` | limitlesstcg.com (direct) | `NewsletterItem[]` | Newsletter |
| `pokebeach` | pokebeach.com (direct) | `NewsletterItem[]` | Newsletter |
| `youtube` | YouTube Data API | `NewsletterItem[]` | Newsletter |
| `collect` | All adapters | Deduplicated, sorted items | Newsletter CLI |

Adapter implementations: `apps/ingest/src/adapters/`

## Static Reference Files (NOT a data store)

These are checked-in reference material for grounding LLM prompts.
They are **static** — do not add new files here from scraping.

| Path | What | Count |
|------|------|-------|
| `apps/ingest/data/guide/` | justinbasil deck-building guides | 32 files |
| `apps/ingest/data/resources/` | justinbasil format/rotation posts | 113 files |
| `apps/ingest/data/videos/` | Video descriptions (PokéBeach podcast) | 398 files |
| `docs/research/pro-guides/` | tcgmasterguide deck archetypes + matchups | 14 files |

## Dev Tools (manual exploration only)

These are for one-off URL inspection. **Never use for production data collection.**

| Tool | Command | When to Use |
|------|---------|-------------|
| fetch:url | `pnpm --filter @pokedojo/ingest fetch:url <url>` | Inspect a single URL's content |
| context:capture | `pnpm --filter @pokedojo/ingest context:capture <site>` | Save browser cookies for a new site |

## Adding a New Source

See `agent-patterns/adding-ingest-source.md` for the full pattern.
