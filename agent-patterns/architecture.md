# PokeDojo Architecture

> System architecture, package boundaries, and data flow for AI agent reference.
> For domain vocabulary, see `CONTEXT.md`. For specific decisions, see `docs/adr/`.

## Vision

PokeDojo is an interactive Pokémon TCG training platform. Free content and tools
drive traffic; paid interactive tutorials are the revenue model.

## Product Surfaces

| Surface | Status | Description |
|---------|--------|-------------|
| **Content Hub** | Live | Articles, Glossary, Guides (MDX + Firestore). SEO/traffic driver. |
| **The Toolbelt** | Live | Deck Checker, Meta Dashboard. Free utility tools for competitive players. |
| **The Lab** | In progress | Interactive training scenarios (XState). Future paid tier. |
| **The Oracle** | Internal | Ingest pipeline (Source→BigQuery→Transform→Firestore). Never user-facing. |

## Data Flow

```
External APIs ──→ Source ──→ BigQuery (raw_items) ──→ Transformer ──→ Firestore (read model)
                              ↑ single source of truth               ↑ app-facing data
```

### Ownership Rules

- **Card/set reference data**: TCGdex → ingest → BQ → card-normalizer → Firestore `cards`, `sets`
- **Tournament/standings data**: Limitless → ingest → BQ → standings-normalizer → Firestore `standings`
- **Training scenarios**: YouTube VODs → ingest → BQ → decision-trainer → Firestore `scenarios`
- **Articles/glossary/guides**: MDX files in repo → build-time static routes
- **`apps/web` MUST NOT call external Pokémon APIs directly** — all external data flows through ingest

### Consuming the Read Model

All app code (web loaders, CLI commands, downstream transformers, agent tools) reads from Firestore via typed Effect services defined in `@pokedojo/logic` and implemented in `@pokedojo/db`. **Never** import `@google-cloud/bigquery` outside `apps/ingest/**` for a repeated read path.

See `agent-patterns/reading-data.md` for the full service inventory, usage patterns, and the (short) list of legitimate exceptions.

### Generated vs Authored

- **Authored**: MDX articles, glossary entries, guides (committed to repo)
- **Ingested raw**: BigQuery `raw_items` table (preserved source data, not app-facing)
- **Normalized read model**: Firestore `cards`, `sets`, `standings` (derived from BQ)
- **Generated training**: Firestore `scenarios` (generated from pipeline, has approval lifecycle)

## Package Boundaries

| Package | Responsibility | Hard Rule |
|---------|---------------|-----------|
| `apps/web` | React Router v7 SSR. Reads Firestore via loaders. | No external API calls. **No `@google-cloud/bigquery` imports.** No side effects in components. **Never imports `@pokedojo/ingest-framework` or `@pokedojo/ingest`.** |
| `apps/ingest` | Sources, transformers, CLI. All external fetching. | Owns all data pipeline code. Only place `@google-cloud/bigquery` is used for writes/transformer reads. |
| `packages/logic` | Pure business logic + domain interfaces (repositories, resolvers). | **Zero side effects.** No Firestore, HTTP, env vars, FS. Defines `CardRepository`, etc. |
| `packages/db` | Firestore-backed implementations of the domain repositories (Effect Layers). | Only DB operations. No business logic. This is what CLI, web, and downstream transformers import for reads. |
| `packages/types` | Effect Schemas and shared type contracts. | No runtime code beyond schemas. |
| `packages/ui` | Shared React + Tailwind components and `globals.css` asset. | No data fetching. |
| `infra` | Pulumi IaC for GCP. | No app logic. |

**Import boundaries:** Workspaces import each other only through package roots or declared `exports` subpaths. Never import another workspace's `src/` internals; lint (`workspace/workspace-boundaries`) rejects deep `/src/` package paths, cross-workspace relative `src/` imports, and forbidden package edges. Shared pure helpers belong in a package root or declared export. `apps/ingest/src/bigquery/raw-items.ts` is a compatibility re-export shim for `@pokedojo/ingest-framework`'s raw-items module.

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
