# PokeDojo Context

> This file helps AI coding agents make correct engineering decisions. It is NOT user-facing documentation.

## Vision

PokeDojo is an interactive Pokémon TCG training platform. The industry only produces walls of text — PokeDojo delivers interactive, structured training that updates with the meta. Free content and tools drive traffic; paid interactive tutorials are the revenue model.

## Product Surfaces

| Surface | Status | Description |
|---------|--------|-------------|
| **The Academy** | In progress | Free educational content. Three sequential guides (Build, Learn, Play) + Glossary. MDX in repo. SEO/traffic driver. |
| **The Dispatch** | Live | Timely content: articles + Dojo Dispatch newsletter archive. Free audience building. |
| **The Toolbelt** | Live | Deck Checker, Card Search, Meta Dashboard. Free utility tools for competitive players. |
| **The Dojo** | Future | Premium interactive training: scenarios (XState), Gyms, progress tracking. Paid tier. |
| **The Oracle** | Internal | Ingest pipeline (Source→BigQuery→Transform→Firestore). Never user-facing. |

### Navigation Model (4 items by user intent)

| Nav Item | Intent | Contains | Free/Paid |
|----------|--------|----------|-----------|
| Academy | "Teach me" | Guides (Build, Learn, Play) + Glossary | Free |
| Dispatch | "What's new" | Articles + Newsletter archive | Free |
| Toolbelt | "Help me do" | Deck Check, Card Search, etc. | Free |
| Dojo | "Practice with me" | Interactive scenarios, Gyms | Paid (future) |

### Academy Guides

Three guides organized by evergreen *skill*, not volatile meta:

- **Build** — How to construct a competitive deck (card roles, ratios, structure, testing)
- **Learn** — How to read and adapt to the metagame (meta literacy, matchups, teching, playtesting)
- **Play** — How to execute in matches (sequencing, prize mapping, resource management, timing)

## Data Flow & Ownership

```
External APIs ──→ Source ──→ BigQuery (raw_items) ──→ Transformer ──→ Firestore (read model)
                              ↑ single source of truth               ↑ app-facing data
```

### Ownership rules

- **Card/set reference data**: TCGdex → ingest → BQ → card-normalizer → Firestore `cards`, `sets`
- **Tournament/standings data**: Limitless → ingest → BQ → standings-normalizer → Firestore `standings`
- **Training scenarios**: YouTube VODs → ingest → BQ → decision-trainer → Firestore `scenarios`
- **Articles/glossary/guides**: MDX files in repo → build-time static routes
- **`apps/web` MUST NOT call external Pokémon APIs directly** — all external data flows through ingest

### Generated vs authored

- **Authored**: MDX articles, glossary entries, guides (committed to repo)
- **Ingested raw**: BigQuery `raw_items` table (preserved source data, not app-facing)
- **Normalized read model**: Firestore `cards`, `sets`, `standings` (derived from BQ)
- **Generated training**: Firestore `scenarios` (generated from pipeline, has approval lifecycle)

## Package Boundaries

| Package | Responsibility | Hard rule |
|---------|---------------|-----------|
| `apps/web` | React Router v7 SSR. Reads Firestore via loaders. | No external API calls. No side effects in components. |
| `apps/ingest` | Sources, transformers, CLI. All external fetching. | Owns all data pipeline code. |
| `packages/logic` | Pure business logic (legality, reprints, scoring). | **Zero side effects.** No Firestore, HTTP, env vars, FS. |
| `packages/db` | Firestore query services (Effect Layers). | Only DB operations. No business logic. |
| `packages/types` | Effect Schemas and shared type contracts. | No runtime code beyond schemas. |
| `packages/ui` | Shared React + Tailwind components. | No data fetching. |
| `infra` | Pulumi IaC for GCP. | No app logic. |

## Engineering Domain Glossary

### Architecture terms

- **Source**: A registered ingest adapter that discovers and fetches data from an external API (TCGdex, Limitless, YouTube). Runs on Cloud Scheduler → Cloud Tasks dispatch.
- **Raw item**: A row in BigQuery `pokedojo_ingest.raw_items`. Preserves source data before normalization. NOT the app's final read model.
- **Source item ID**: Per-source dedupe key (combined with `source` + `content_type`). Must be stable across runs.
- **Transformer / Normalizer**: A pipeline that reads BQ raw data and writes app-ready Firestore documents. Multi-pass capable. Examples: `card-normalizer`, `standings-normalizer`, `decision-trainer`.
- **Firestore read model**: App-facing normalized collections (`cards`, `sets`, `standings`, `scenarios`). Derived from BigQuery — never hand-edited.
- **Work unit**: A single item discovered by a source and processed independently (via Cloud Tasks in prod). Processing MUST be idempotent.
- **Watermark**: Source-specific cursor/state stored after a completed run. Enables incremental discovery.
- **Ingest run**: Firestore-tracked lifecycle for one source execution. Has status, counts, metadata, mutex, TTL.
- **Content type**: BQ `content_type` field classifying the row shape: `card`, `set`, `article`, `deck_list`, `tournament_result`, `vod_transcript`, etc.
- **Category**: BQ `category` field for product/semantic classification: `core`, `meta-analysis`, `tournament-results`, `strategy`, `video`, etc.

### Pokémon TCG terms (code-relevant)

- **Standard rotation**: Only cards with certain regulation marks are legal in Standard format. Drives deck checker legality.
- **Regulation mark**: Letter printed on modern cards (D, E, F, G, H, I) determining format legality. Standard currently allows G+.
- **Reprint legality**: A card with the same name in a newer legal set makes ALL printings of that name Standard-legal. Key for deck checker correctness.
- **Card identity vs printing**: "Charizard ex" (gameplay name) ≠ `sv03-006` (specific printing ID). Reprints share identity but have different printing IDs.
- **Live code**: TCG Live's set abbreviation (e.g., "SSP", "SVI", "MEW"). Maps to TCGdex `abbreviation.official`. Used in deck exports.
- **Deck export format**: TCG Live's text format for decklists. Format: `{count} {name} {liveCode} {number}`. Sections: Pokémon, Trainer, Energy.
- **Archetype**: A meta deck family/classification (e.g., "Charizard ex", "Lugia VSTAR"). Used for meta dashboards and standings grouping. NOT a literal decklist.
- **Standing**: Tournament result for a specific player/placement. Distinct from decklist and tournament metadata.
- **Board state**: Serialized game state for a scenario step. Must be deterministic and serializable — not React component state.
- **Game action vs game event**: `GameAction` is a player choice (play card, attack, retreat). `GameEvent` is a consequence/state change (damage dealt, prize taken). Defined in `packages/types`.

### Naming conventions

- **Card doc ID**: `{LIVE_CODE}-{localId}` (e.g., `SSP-076`, `SVI-001`). Padding is era-dependent.
- **Set doc ID**: Live code (e.g., `SSP`, `SVI`).
- **TCGdex ID**: Internal API identifier (e.g., `sv08`, `sv08-076`). NOT used as Firestore doc IDs.
- **LocalId**: The collector number within a set. Padding varies by era (3-digit for SV+, unpadded for early SWSH).

## Terminology Mapping (Internal → Public)

Engineering metaphors MUST NOT appear in user-facing content.

| Internal (docs/code) | Public (user-facing) | Where |
|---------------------|---------------------|-------|
| The Oracle | *(never shown)* | Internal only |
| Transformer/normalizer | *(never shown)* | Internal only |
| Developer Rule | Dojo Discipline | Glossary headings |
| Game algorithms | Training sequences | Copy |
| Board state object | Board position | Scenario UI |
| Deck array | Deck | All user content |

**Rule:** If a term would confuse a 14-year-old TCG player, it doesn't belong in the UI.

## Tech Stack

- **Monorepo**: Turborepo + pnpm
- **App**: React Router v7 (SSR) on Google Cloud Run
- **Database**: Firestore (app data) + BigQuery (raw data warehouse)
- **Validation**: Effect Schema (`@effect/schema`)
- **Side Effects**: Effect-TS 3.21.2
- **Simulation**: XState 5.31.1
- **IaC**: Pulumi (TypeScript)
- **Content**: MDX files in repo
- **Versions**: See `docs/agents/version-baseline.md` for exact pinned versions

