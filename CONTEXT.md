# PokeDojo Context

> This file helps AI coding agents make correct engineering decisions. It is NOT user-facing documentation.

## Vision

PokeDojo is an interactive Pokémon TCG training platform. The industry only produces walls of text — PokeDojo delivers interactive, structured training that updates with the meta. Free content and tools drive traffic; paid interactive tutorials are the revenue model.

## Product Surfaces

| Surface | Status | Description |
|---------|--------|-------------|
| **The Academy** | In progress | Free educational content. Three sequential guides (Build, Learn, Play) + Glossary. MDX in repo. SEO/traffic driver. |
| **The Dispatch** | Live | Timely content: articles + Dojo Dispatch newsletter archive. Free audience building. |
| **The Toolbelt** | Live | Deck Check, Deck Audit, Card Search, Meta Dashboard, and **The Workshop** (deck registry, versioning, play history, study drills). Free utility tools and — increasingly — deeper interactive prep tools for competitive players. |
| **The Dojo** | Future | Premium interactive training: Techniques (competitive competencies) practiced through Katas (bite-sized exercises), with Belt progression tracking. Paid tier. |
| **The Oracle** | Internal | Ingest pipeline (Source→BigQuery→Transform→Firestore). Never user-facing. |

### Navigation Model (5 items)

| Nav Item | Intent | Contains | Free/Paid |
|----------|--------|----------|-----------|
| Academy | "Teach me" | Guides (Build, Learn, Play) + Glossary | Free |
| Articles | "Read a guide" | Long-form strategy articles | Free |
| Newsletter | "What's new" | Dojo Dispatch newsletter archive | Free |
| Toolbelt | "Help me do" | Deck Check, Deck Audit, Card Search, Workshop | Free |
| Dojo | "Practice with me" | Interactive scenarios, Gyms | Paid (future) |

"The Dispatch" is the product-surface name; its nav items are Articles + Newsletter.

### Academy Guides

Three guides organized by evergreen *skill*, not volatile meta. Target audience: players who know the game and want to compete. Beginners get hand-held in the Dojo (paid).

#### Build — How to construct a competitive deck (11 chapters)

1. What Makes a Deck Work — 60-card constraint, consistency vs power, why ratios matter
2. Your Attack Plan — Main attacker, secondary attackers, prize trade math
3. Draw and Search — Draw supporters, search cards, draw engine composition
4. Energy and Acceleration — Energy counts, special energy, accel Pokémon/items
5. Consistency and Setup — Ball counts, evolution lines, bench setup, setup Pokémon
6. Gusting and Prize Targeting — Boss's Orders, gust items, choosing KO targets
7. Switching and Mobility — Switch cards, pivot Pokémon, retreat cost, prize denial
8. Disruption and Control — Hand disruption, ability lock, resource removal, mill
9. Recovery and Tech — Recovery cards, tech cards, flex slots, meta choices
10. The Deck Stencil — Template ratios, putting it all together, skeleton
11. Testing and Iteration — How to test, what to track, when to cut, net-decking, getting live reps (online vs paper vs locals)

#### Learn — How to read and adapt to the metagame (7 chapters)

1. What Is a Metagame — Definition, formation, shifts
2. Reading Tournament Results — Limitless, RK9, Day 2 data, sample sizes
3. Tiers and Archetypes — Tier classification, why tiers shift
4. Matchup Spreads — Matchup charts, favorable/unfavorable, interpreting data
5. Making a Meta Call — Expected meta, prediction, risk/reward
6. Teching Your Deck — Tech cards, how many, over-teching traps
7. Playtesting with Purpose — Efficient testing, tracking results, types of practice (casual vs competitive reps)

#### Play — How to execute in matches (7 chapters)

1. Turn Structure and Timing — Turn phases, first turn rules, between-turns, opening hand evaluation
2. Sequencing Your Turn — Optimal play order, thin-before-draw, ability ordering, common mistakes
3. Prize Mapping — Planning KO path, prize trade math, 2-2-2 vs 3-2-1, disrupting theirs
4. Resource Management — When to play supporters, hand conservation, deck awareness, knowing your outs
5. Board Positioning — Bench management, active slot choices, when to retreat, when to sacrifice
6. Reading Your Opponent — Identifying archetype, predicting plays, playing around threats
7. Closing Games — Endgame sequencing, N to 1, final turns, time management in rounds

## Data Flow & Ownership

```
External APIs ──→ Source ──→ BigQuery (raw_items) ──→ Transformer ──→ Firestore (read model)
                              ↑ single source of truth               ↑ app-facing data
```

### Ownership rules

- **Card/set reference data**: TCGdex → ingest → BQ → card-normalizer → Firestore `cards`, `sets`
- **Tournament/standings data**: Limitless → ingest → BQ → standings-normalizer → Firestore `standings`
- **Training scenarios**: YouTube VODs → ingest → BQ → decision-trainer → Firestore `scenarios`
- **Articles/glossary/guides**: MDX files in repo → build-time static routes; curated glossary sources seed Firestore `glossary` and are read by `apps/web`
- **`apps/web` MUST NOT call external Pokémon APIs directly** — all external data flows through ingest

### Generated vs authored

- **Authored**: MDX articles, curated glossary sources (`TCG_GLOSSARY` + glossary MDX), guides (committed to repo; glossary sources seed Firestore)
- **Ingested raw**: BigQuery `raw_items` table (preserved source data, not app-facing)
- **Normalized read model**: Firestore `cards`, `sets`, `standings` (derived from BQ)
- **Generated training**: Firestore `scenarios` (generated from pipeline, has approval lifecycle)

### Data integrity rules

- **No silent defaults for missing data.** If a value is unknown, it MUST be `null`/`undefined` — never a fabricated placeholder (e.g., "today's date" for an unknown publish date, empty string for a missing title). Defaults hide data quality problems and make bugs invisible.
- **Nullable over fake.** If a field can legitimately be absent, make the schema nullable. Don't paper over it with sentinel values (`""`, `"unknown"`, `1970-01-01`).
- **Fail loud at ingest, degrade gracefully at display.** The pipeline should surface missing data as warnings/nulls. The web app can choose to hide or filter null entries — but the raw data must reflect reality.

## Package Boundaries

| Package | Responsibility | Hard rule |
|---------|---------------|-----------|
| `apps/web` | React Router v8 SSR. Reads Firestore via loaders. | No external API calls. No side effects in components. |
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
- **Facet**: A hard, server-side filter on the card pool used by card search (type, stage, HP range, mechanic, set, function, …). Values within one facet OR together; different facets AND. Facets come from the URL, from the filter dialog, or from the LLM parse of the text box — once parsed they are materialized into URL state and rendered as removable chips with no visible difference by origin. Facets narrow the pool; they never change ranking. _Avoid:_ "filter" for the parsed kind, "attribute" (the retired `CardFunctionQueryAttributes`).
- **Card function**: A card's functional role as a relation `function × target × source × scope` (e.g. heal-damage-item-active), stored in the `card_functions` collection and driving the function-search Toolbelt tool. The single LLM-classified source of truth for what a card *does*.
- **Card role (axis)**: A coarse strategic bucket (e.g. draw-search, gust-targeting) used by Deck Audit to judge deck coverage. Roles are *derived* from card functions via a partial verb→axis mapping in `packages/logic` — never classified independently. A verb with no evidence-backed axis maps to nothing rather than being forced into a bucket. _Avoid:_ a second LLM prompt for roles; `card_roles` as an independently-written collection.
- **Work unit**: A single item discovered by a source and processed independently (via Cloud Tasks in prod). Processing MUST be idempotent.
- **Watermark**: Source-specific cursor/state stored after a completed run. Enables incremental discovery.
- **Ingest run**: Firestore-tracked lifecycle for one source execution. Has status, counts, metadata, mutex, TTL.
- **Content type**: BQ `content_type` field classifying the row shape: `card`, `set`, `article`, `deck_list`, `tournament_result`, `vod_transcript`, etc.
- **Category**: BQ `category` field for product/semantic classification: `core`, `meta-analysis`, `tournament-results`, `strategy`, `video`, etc.

### Toolbelt content terms

- **Workshop**: The deck-oriented interactive area within The Toolbelt. A player's home for saving decks, versioning them as they iterate, tracking match history, comparing lists against archetype profiles, and (future) drilling recall of the deck's cards and lines. Available via web (`/toolbelt/workshop`) and CLI (`pnpm ops deck|game *`) with a shared `WorkspaceStore` service. _Avoid:_ "deck manager" (too generic), "vault", "lab", "pit" (candidate names that lost — Workshop is the chosen term).
- **Workspace**: A single user's private collection of Workshop data (Decks, DeckVersions, Games), keyed by their auth uid. Local-first: usable offline, synced to Firestore in the background. Every visitor gets one (anonymous auth); signing in makes it portable across devices. _Avoid:_ "account data", "profile" (a Workspace is Workshop content, not identity).
- **Deck**: A named, tracked identity in the Workshop (e.g., "My Festival Lead"). Long-lived; aggregate stats attach here. Distinct from a raw decklist — a Deck has metadata (name, archetype hint, format), a fork lineage pointer, and N `DeckVersion` records. _Avoid:_ "list" (that's the decklist text inside a `DeckVersion`).
- **DeckVersion**: An immutable snapshot of a `Deck`'s decklist at a point in time. Every `deck save` creates a new `DeckVersion` — no overwrites. Enables per-version stats and rollback. Diffs between versions are computed at read time from full snapshots (not stored as diffs). _Avoid:_ "revision", "edit".
- **Synced log**: A battle log that PTCGL Tracker delivered to a player's Workspace and that isn't a Game yet. It has no deck and may have no known player side. Assigning it a deck turns it into a Game; dismissing it drops it from the Inbox. Either way its Log record stays. _Avoid:_ "orphan game", "unassigned game" (a Game always belongs to a Deck), "upload".
- **Log record**: The durable dedupe record for one battle log in a Workspace (`syncedLogs/{logKey}`, keyed by the normalised log's hash), shared by tracker sync, paste, import and backfill. A Synced log is a Log record while it's pending; once the log is filed as a Game the record points at that Game, and once dismissed (or its Game deleted) it stays dismissed. It means the same log never becomes two Games, and a dismissed or deleted log stays out of the Inbox when the tracker re-sends it. _Avoid:_ "synced log" for a filed log's record (it was never necessarily synced), "dedupe entry".
- **Inbox**: The Workshop list of a player's Synced logs that are waiting to be assigned a deck. _Avoid:_ "queue", "pending games".
- **Fork**: A separate `Deck` with `parentDeckId` set to another. Semantically means "this is a distinct line I want to track separately" — fresh stats, new identity. Use when the variation is fundamental enough that shared stats would mislead. _Avoid:_ "copy", "clone" (imply mechanical duplication; fork implies intentional divergence).

### Identity terms

- **Account**: A user's sign-in identity — their email and linked providers (Google, email-link). The site-wide identity surface, distinct from a Workspace (which is their Workshop *content*). Every visitor has one implicitly (anonymous-first); linking a provider upgrades it in place and preserves the Workspace. _Avoid:_ "profile" (social/public connotation, and an existing Workspace synonym), "user" (the Firebase object).

- **Tracker token**: A per-device credential that a signed-in Account gives to PTCGL Tracker. It can only deliver Synced logs to that Account's Workspace, and the Account can revoke it. _Avoid:_ "API key" (implies general API access), "session".

### Dojo content terms

- **Technique**: A competitive competency taught in the Dojo (e.g., Sequencing, Prize Mapping, Damage Math). Groups related Katas under one trainable skill. _Avoid:_ "skill" (ambiguous with skill level), "module" (too generic), "discipline" (already used for glossary headings).
- **Kata**: A single bite-sized interactive exercise within a Technique. ~2 minutes. Multiple modalities: multiple-choice, timed drill, drag-and-drop, flashcard, scenario. _Avoid:_ "lesson" (implies passive), "quiz" (implies memorization only).
- **Belt**: A player's progression level within a Technique. Represents mastery through practice volume + accuracy. _Avoid:_ "rank" (too generic), "level" (too gamey), "grade" (too academic).
- **Gym**: A curated collection of Katas, typically spanning one Technique. The user-facing container in the Dojo UI. _Avoid:_ "course" (too academic), "module" (internal only).

### Pokémon TCG terms (code-relevant)

- **Battle log**: The per-match play-by-play text PTCG Live renders on the player's machine and
  copies to the clipboard when they click Export; it is never stored on disk or sent over the
  network. Parsed by `@dierkens.dev/ptcgl-battle-log-parser` (MIT, 7 locales), bridged into
  Effect at `packages/logic/src/game-log/npm-adapter.ts` — see ADR 0014. _Avoid:_ "replay",
  "match history" (PTCG Live has neither).
- **Battle-log capture**: Saving a battle log for analysis. It lives in the standalone PTCGL Tracker
  app ([cdierkens/ptcgl-battle-log-tracker](https://github.com/cdierkens/ptcgl-battle-log-tracker));
  its glossary owns the capture terms (capture drawer, Continue shield).
- **Ruleset**: A top-level legality dimension a player selects (Standard, Expanded, GLC, Unlimited, plus open ids such as a Trainer Trials id). Every card pool, search index, and legality check is parameterized by ruleset via `isLegalPrinting(card, ruleset)` in `packages/logic` — never a hardcoded mark threshold at call sites. Deck-level ruleset rules (GLC singleton/one-type/ban list) live in deck tooling, not in card search. Only Standard is populated today. _Avoid:_ "mode", "rotation" (rotation is the *event* that changes Standard's pool).
- **Standard rotation**: Only cards with certain regulation marks are legal in the Standard ruleset. Drives deck checker legality.
- **Regulation mark**: Letter printed on modern cards (D, E, F, G, H, I, J) determining ruleset legality. Standard currently allows H+. Cards with no mark (e.g. Classic Collection reprints) are never Standard-legal.
- **Reprint legality**: A card with the same name in a newer legal set makes ALL printings of that name Standard-legal. Key for deck checker correctness.
- **Card identity vs printing**: "Charizard ex" (gameplay name) ≠ `sv03-006` (specific printing ID). Reprints share identity but have different printing IDs.
- **Type vs attack energy cost**: A Pokémon's `types` is its *own* type(s); an attack's `cost` is the *energy required to use it*. Both use the same 11 canonical TCG energy names (`Grass, Fire, Water, Lightning, Psychic, Fighting, Darkness, Metal, Fairy, Dragon, Colorless`). Search queries normalize colloquial alternates of the *same* TCG type (dark→Darkness, electric→Lightning, steel→Metal), never game-type→TCG-type mappings. _Avoid:_ treating "dark pokemon" (type) as "dark-energy attack" (cost).
- **Live code**: TCG Live's set abbreviation (e.g., "SSP", "SVI", "MEW"). Maps to TCGdex `abbreviation.official`. Used in deck exports.
- **Deck export format**: TCG Live's text format for decklists. Format: `{count} {name} {liveCode} {number}`. Sections: Pokémon, Trainer, Energy.
- **Archetype**: A meta deck family/classification (e.g., "Dragapult Dusknoir", "Raging Bolt Ogerpon"). Defined by 1-3 signature Pokemon. Used for profiling, standings grouping, and deck audit matching. NOT a literal decklist.
- **Archetype profile**: Pre-computed Firestore document (`archetype_profiles` collection) containing core cards, signature cards, variable cards, variant metadata (variantName, parentArchetype), and `sampleSize` (distinct decklists) for a deck variant. Generated by the `archetype-profiler` transform pipeline over every distinct decklist in the current format window; an archetype needs ≥10 distinct lists to get a profile.
- **Event tier**: Provenance label on every ingested decklist/standing saying what kind of tournament it came from: `worlds`, `international`, `regional`, `special` (official Play! Pokémon events on limitlesstcg.com) or `online` (community events on play.limitlesstcg.com). Weighting by tier is a downstream choice; ingestion records all tiers. _Avoid:_ "official vs unofficial", "tournament type" (Limitless uses that for its URL filter only).
- **Signature card**: A Pokemon that identifies an archetype variant — present in ≥85% of weighted lists and matching tokens from the variant label. Used for archetype matching.
- **Variant**: A sub-classification within a coarse archetype (e.g., "Dragapult Dusknoir" is a variant of "Dragapult ex"). Sourced from Limitless TCG with `variants=true`.
- **Standing**: Tournament result for a specific player/placement. Distinct from decklist and tournament metadata.
- **Board state**: Serialized game state for a scenario step. Must be deterministic and serializable — not React component state.
- **Game action vs game event**: `GameAction` is a player choice (play card, attack, retreat). `GameEvent` is a consequence/state change (damage dealt, prize taken). Defined in `packages/types`.
- **Matchup**: A pairing of the deck's archetype against a confirmed opponent archetype, tagged per saved game. Games without a confirmed opponent archetype are "unknown", not a matchup. _Avoid:_ "pairing", "versus record".
- **Matchup baseline**: Community expected win % for a matchup, scraped from Limitless matchups pages into the `matchup_baselines` Firestore collection. The reference point a player's own record is compared against. _Avoid:_ "meta winrate".
- **Matchup dossier**: Per-deck aggregation of saved games grouped by matchup — record, baseline comparison, tempo stats. Personal evidence, not community data. _Avoid:_ "matchup dashboard", "deck guide" (guides are prose; the dossier is derived from your own logs).
- **Deck lineage**: A workshop deck plus all its `parentDeckId` ancestors and descendants (e.g. Frosslass v1 → v2 → v3, which are separate decks). The unit of the deck dashboard — stats aggregate across the lineage by default. _Avoid:_ grouping by archetype slug (merges unrelated experiments); "deck family".
- **Deck iteration vs fork**: Iteration is any list change on the same deck (edit or pasted replacement) — a new `DeckVersion`. A fork is a deliberate parallel line — a new `Deck` with `parentDeckId`. "Variant" is a synonym for fork, not a third concept. _Avoid:_ "variant" as a distinct mechanism; creating a new deck for a small tweak.

### Card function verbs (search taxonomy)

The `card_functions` taxonomy classifies cards by *function*. These are the ones
most prone to conflation; they must stay distinct in the classifier.

- **Gust**: Force an opponent's Pokémon (usually from the bench) into the Active spot. Source can be supporter/item/ability/attack — any effect that forces the switch. _Avoid_: any effect that merely *damages* a benched Pokémon (that is snipe/spread, not gust). Examples: Boss's Orders, Prime Catcher, Counter Catcher, Hariyama.
- **Pivot**: Switch or retreat **your own** Active Pokémon to the bench (for free, or with retreat aid). _Avoid_: "gust" (gust moves the *opponent*). Examples: Switch, Air Balloon, Latias ex, Rescue Board.
- **Bounce**: Return a Pokémon to its owner's **hand**, discarding attached cards. _Avoid_: "pivot" (stays in play) and "gust" (moves to active). Examples: Scoop Up Net, Penny.
- **Snipe**: Deal damage / place damage counters on a **single** targeted Pokémon on the opponent's bench. _Avoid_: "gust" (no forced switch), "spread" (multi-target). Examples: Fezandipiti ex "Cruel Arrow", Dusknoir "Cursed Blast".
- **Spread**: Place damage counters across **multiple** of the opponent's Pokémon. _Avoid_: "snipe" (single-target). Examples: Dragapult ex "Phantom Dive", Froslass.
- **Heal**: Remove damage counters / heal HP. _Avoid_: "cleanse" (removes special *conditions*, not damage). Examples: Jumbo Ice Cream, Wally's.
- **Cleanse**: Remove special conditions (poison/burn/sleep/confusion/paralysis). _Avoid_: "heal" (damage). Example: Full Heal.

### Newsletter terms

- **Story**: One editorial unit in a newsletter edition. Has headline, blurb, and 0..5 source links. Grouped into sections by category.
- **Highlight**: A source link the writer flagged as the editorial anchor for a story — the link a reader should click if they only click one. Optional, 0..3 per story, counts against the 5-source cap. When absent, the story renders as aggregate (all sources equal weight). _Avoid:_ "primary" (implies exactly one), "featured" (overloaded with meta content).
- **Supporting source**: A source link that fills out the story after highlights are picked. Selected by the source-selection pass (Pass 3b) with platform-diversity constraints. Renders below/after highlights.
- **Aggregate story**: A story with zero highlights — all sources rendered equally. Used when no single link is the clear anchor (e.g., a broad meta-shift story synthesized from many sources).

### Naming conventions

- **Card doc ID**: TCGdex card id `{tcgdexSetId}-{localId}` (e.g., `sv08-076`, `30th-c-001`). Unique by construction; set ids may contain `-` and `.`, so never split a card doc ID on the first `-`. _Avoid:_ `{LIVE_CODE}-{localId}` as a key (live codes are not unique across sets — e.g. `30C`).
- **Set doc ID**: TCGdex set id (e.g., `sv08`, `30th-c`). `liveCode` is a queryable field on the set doc, not the key.
- **Live code ambiguity**: One live code may map to several TCGdex sets (main set + companion collection). Live refs are unique by design (companion cards carry a prefixed number, e.g. `CEL CC1`), so the live-code index is a unique map via the **parent-prefix rule**: the set whose TCGdex id prefixes every other candidate (`30th` over `30th-c`) is Live-addressable; two unrelated sets sharing a live code is an upstream data error that fails the catalog build. `cardCount` is not a signal (promo sets report 0 and are playable). _Avoid:_ ranking or tiebreaking candidate sets at read time.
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
| Competitive competency / skill category | Technique | Dojo UI, progress tracking |
| Player progression level | Belt | Dojo UI, progress tracking |

**Rule:** If a term would confuse a 14-year-old TCG player, it doesn't belong in the UI.

## Tech Stack

- **Monorepo**: Turborepo + pnpm
- **App**: React Router v8 (SSR) on Google Cloud Run
- **Database**: Firestore (app data) + BigQuery (raw data warehouse)
- **Validation**: Effect Schema (`@effect/schema`)
- **Side Effects**: Effect-TS 3.21.2
- **Simulation**: XState 5.31.1
- **IaC**: Pulumi (TypeScript)
- **Content**: MDX files in repo
- **Versions**: See `docs/agents/version-baseline.md` for exact pinned versions

