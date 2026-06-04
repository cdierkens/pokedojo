# PokeDojo Domain Language

PokeDojo is an interactive Pokémon TCG training platform that delivers structured, interactive content instead of walls of text.

> For architecture, package boundaries, and data flow see `agent-patterns/architecture.md`.
> For specific decisions see `docs/adr/`. For version pins see `docs/agents/version-baseline.md`.

## Architecture

**Source**:
A registered ingest adapter that discovers and fetches data from an external API.
_Avoid_: fetcher, scraper, crawler

**Raw item**:
A row in BigQuery `pokedojo_ingest.raw_items` preserving source data before normalization. Not the app's final read model.
_Avoid_: record, document, entry

**Transformer**:
A pipeline that reads BQ raw data and writes app-ready Firestore documents. Multi-pass capable.
_Avoid_: normalizer (use as synonym only in compound names like "card-normalizer"), processor, handler

**Firestore read model**:
App-facing normalized collections (`cards`, `sets`, `standings`, `scenarios`) derived from BigQuery.
_Avoid_: database, store, cache

**Work unit**:
A single item discovered by a source and processed independently. Processing MUST be idempotent.
_Avoid_: task, job, message

**Watermark**:
Source-specific cursor stored after a completed run. Enables incremental discovery.
_Avoid_: checkpoint, bookmark, offset

**Ingest run**:
Firestore-tracked lifecycle for one source execution. Has status, counts, metadata, mutex, TTL.
_Avoid_: job, execution, batch

**Content type**:
BQ field classifying the row shape: `card`, `set`, `deck_list`, `tournament_result`, `vod_transcript`.
_Avoid_: kind, category (that's a separate field)

## Pokémon TCG

**Standard rotation**:
Only cards with certain regulation marks are legal in Standard format.
_Avoid_: ban list, rotation list

**Regulation mark**:
Letter printed on modern cards (D, E, F, G, H, I) determining format legality. Standard currently allows G+.
_Avoid_: set symbol, format marker

**Reprint legality**:
A card with the same name in a newer legal set makes ALL printings of that name Standard-legal.
_Avoid_: reprint rule, functional reprint (that's a different concept)

**Card identity**:
A gameplay card defined by name and rules text. Multiple printings share one identity.
_Avoid_: card, printing (use "printing" for the physical/specific version)

**Printing**:
A specific release of a card identity in a specific set (e.g., `sv08-076`).
_Avoid_: card (ambiguous), version

**Live code**:
TCG Live's set abbreviation (e.g., "SSP", "SVI", "MEW"). Maps to TCGdex `abbreviation.official`.
_Avoid_: set code, set ID, abbreviation

**Deck export format**:
TCG Live's text format for decklists. Format: `{count} {name} {liveCode} {number}`.
_Avoid_: deck list text, paste format

**Archetype**:
A meta deck family/classification (e.g., "Charizard ex", "Lugia VSTAR"). NOT a literal decklist.
_Avoid_: deck, list, build

**Standing**:
Tournament result for a specific player/placement. Distinct from decklist and tournament metadata.
_Avoid_: result, placement, finish

## Training & Simulation

**Board state**:
Serialized game state for a scenario step. Must be deterministic and serializable.
_Avoid_: game state, component state, UI state

**Game action**:
A player choice (play card, attack, retreat). Defined in `packages/types`.
_Avoid_: move, event (that's a consequence, not a choice)

**Game event**:
A consequence/state change (damage dealt, prize taken). Distinct from game action.
_Avoid_: action (that's a player choice), effect

**Scenario**:
An interactive training exercise with decision points. Has an approval lifecycle before going live.
_Avoid_: lesson, tutorial, exercise

## Naming Conventions

**Card doc ID**:
`{LIVE_CODE}-{localId}` (e.g., `SSP-076`, `SVI-001`). Padding is era-dependent.
_Avoid_: card ID, document key

**Set doc ID**:
Live code (e.g., `SSP`, `SVI`).
_Avoid_: set ID, set key

**TCGdex ID**:
Internal API identifier (e.g., `sv08`, `sv08-076`). NOT used as Firestore doc IDs.
_Avoid_: card ID, doc ID

**LocalId**:
The collector number within a set. Padding varies by era (3-digit for SV+, unpadded for early SWSH).
_Avoid_: card number, collector number (acceptable in user-facing text only)

## Product Surfaces

**Content Hub**:
Articles, Glossary, Guides. SEO/traffic driver. MDX + Firestore.
_Avoid_: blog, docs, wiki

**The Toolbelt**:
Free utility tools for competitive players (Deck Checker, Meta Dashboard).
_Avoid_: tools page, utilities

**The Lab**:
Interactive training scenarios (XState). Future paid tier.
_Avoid_: simulator, game, trainer

**The Oracle**:
Ingest pipeline. Source→BigQuery→Transform→Firestore. Never user-facing.
_Avoid_: backend, ETL, data pipeline (acceptable in technical docs)

