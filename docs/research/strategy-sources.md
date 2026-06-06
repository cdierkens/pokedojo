# Strategy Content Sources

Catalog of sources for grounding Learn & Play academy guides.
Last updated: 2026-06-06

## Already Collected (Local)

| Source | Location | Count | Coverage |
|--------|----------|-------|----------|
| justinbasil | `apps/ingest/data/guide/` | 32 files | Deck building fundamentals |
| tcgmasterguide | `docs/research/pro-guides/` | 14 files | Deck archetypes, matchups |
| Reddit r/pkmntcg | `apps/ingest/data/strategy/` | 8 files | Meta reports, tier analysis, competitive mindset |
| Pokemon.com | `apps/ingest/data/strategy/` | 2 files | Official deck walkthroughs |
| PokéBeach | `apps/ingest/data/strategy/` | 2 files | Deck deep-dives |
| justinbasil videos | `apps/ingest/data/videos/` | 398 files | Video descriptions/summaries |

## In BigQuery (Pipeline-Ingested)

| Source | Category | Count | Notes |
|--------|----------|-------|-------|
| Limitless | meta-analysis | 5,745 | Tournament meta/deck compositions |
| Limitless | tournament-results | 37 | Event results |
| YouTube | strategy | 10 | Video metadata |
| Reddit | meta-analysis | 16 | Posts |
| PokéBeach | news/strategy | 43 | Article metadata |
| Pokemon.com | strategy | 10 | Official articles |
| TCGDex | core | 38,332 | Card data |

---

## NEW Ingest Targets (Validated)

### ✅ Confirmed Accessible — Native Fetch

| Source | URL Pattern | Content Type | Value |
|--------|-------------|-------------|-------|
| Limitless Decks | `play.limitlesstcg.com/decks` | Meta share %, win rates, matchup data | HIGH — current meta composition |
| Limitless Deck Detail | `play.limitlesstcg.com/decks/{archetype}?format=standard` | Deck lists, matchup tables | HIGH — archetype deep-dives |
| Limitless Tournaments | `play.limitlesstcg.com/tournaments` | Event results, standings | MEDIUM — tournament data |
| SixPrizes (archive) | `sixprizes.com/{year}/{month}/{day}/{slug}` | Strategy articles (pre-2020) | MEDIUM — evergreen competitive concepts |
| SixPrizes RSS | `sixprizes.com/feed/` | Article discovery | Discovery feed |

### ✅ Confirmed Accessible — Chrome + Cookies

| Source | URL Pattern | Cookie Context | Content Type | Value |
|--------|-------------|---------------|-------------|-------|
| Reddit r/pkmntcg | `old.reddit.com/r/pkmntcg/comments/...` | reddit.json | Strategy posts, meta reports | HIGH |
| PokéBeach articles | `pokebeach.com/YYYY/MM/slug` | pokebeach.json | Deck analysis, meta articles | HIGH |
| Pokemon.com strategy | `pokemon.com/us/strategy/...` | pokemon.json | Official deck walkthroughs | MEDIUM |

### ✅ Confirmed Accessible — Chrome Only (403 on native fetch)

| Source | URL Pattern | Content Type | Value |
|--------|-------------|-------------|-------|
| pokemoncard.io | `pokemoncard.io/articles` | 1,498 articles (meta reports, deck guides, news) | HIGH — large article archive |
| TCGPlayer Infinite | `tcgplayer.com/content/pokemon/` | Deck guides, strategy articles (Dragapult guide, etc.) | HIGH — pro strategy content |

### ⚠️ Accessible via Chrome — Low Value for Physical TCG Strategy

| Source | URL | Content | Why Low Value |
|--------|-----|---------|---------------|
| pokemon-zone.com | pokemon-zone.com/articles/ | TCG Pocket guides | Mobile game, not physical TCG |
| PokéGuardian | pokeguardian.com | Card reveals, set news | News only, no strategy |
| Medium /tag/pokemon-tcg | medium.com/tag/pokemon-tcg | 39 stories total | Too sparse |

### ❌ Confirmed Dead (DNS ENOTFOUND)

| Source | Status | Notes |
|--------|--------|-------|
| pokegoldfish.com | DNS ENOTFOUND | Domain dead |
| ptcgradio.com | DNS ENOTFOUND | Domain dead |
| cardclasher.com | DNS ENOTFOUND | Domain dead |
| pokescrubs.com | DNS ENOTFOUND | Domain dead |
| stadiumprism.com | DNS ENOTFOUND | Domain dead |
| pkmntcg.guru | DNS ENOTFOUND | Domain dead |
| justinbasil.com | DNS ENOTFOUND | Domain dead (content already cached locally) |
| VictoryRoad | DNS ENOTFOUND | Domain dead |

### ❌ Accessible But Not Useful

| Source | Status | Notes |
|--------|--------|-------|
| ChannelFireball | Merged into TCGPlayer | Redirects to tcgplayer.com (403) |
| Metafy.gg | Loads fine | All strategy content is paid video ($5-$30) |

### 🔍 Not Yet Discovered — Worth Searching

| Source Type | Where to Find | Notes |
|------------|---------------|-------|
| YouTube strategy channels | Azul GG, Tablemon, ZapdosTCG, Tricky Gym, OmniPoke | Video descriptions + timestamps via YouTube API |
| Reddit weekly threads | r/pkmntcg "Meta Monday", "Deck Help" | Recurring community meta discussion |
| Substack/blog strategy writers | Search needed | Individual content creators |
| Discord server archives | Competitive discords | Would need manual collection |

---

## Recommended Ingest Priority

1. **pokemoncard.io articles** — 1,498 articles, meta reports + deck guides, Chrome required
2. **TCGPlayer Infinite** — pro deck guides (Dragapult, etc.), Chrome required
3. **Limitless Decks meta page** — structured data, current meta, accessible natively
4. **SixPrizes archive** — hundreds of strategy articles, accessible natively via RSS
5. **PokéBeach strategy articles** — Chrome scrape on discovery from homepage
6. **Reddit strategy posts** — Chrome scrape, need to find posts via subreddit browsing
7. **YouTube descriptions** — YouTube API, structured metadata

## Tools

- **`pnpm fetch:url <url> [--out file] [--html]`** — Chrome + cookie injection
- **`pnpm context:capture <site>`** — Save cookies for new sites
- **BigQuery** — `bq query` against `pokedojo_ingest.raw_items`
- **Cookie contexts:** `data/contexts/{reddit,pokebeach,pokemon,twitter}.json`
