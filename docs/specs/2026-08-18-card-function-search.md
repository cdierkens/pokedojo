# Card Function Search (semantic + structural card lookup)

**Status:** Draft (post-grilling)
**Date:** 2026-08-18

## Problem

You can't ask the card pool a *functional* question. Today:

- `CardSearch` does literal token matching against `searchTokens` — "energy
  acceleration" never surfaces Crispin, because Crispin says "attach," not
  "accelerate."
- `card_roles` + `CardClassifier` exist (7 coarse LLM axes), but they're consumed
  *for deck-audit* only — there is no reverse lookup (`role → cards`).
- Manual workflow this forces (observed in session): "what accelerates energy for
  three colors" → Crispin; "what non-Supporter tutors a Supporter" → Meowth ex /
  Secret Box; "what heals a big ex" → Jumbo Ice Cream / Wally's / AZ's. All done
  by hand, one card at a time.

Goal: query the card pool by **function**, combined with **structure**, and rank
by **context** — "find a heal card for a 300+ HP ex that pivots the active."

## Deliverable

A hosted search tool: a web UI (Toolbelt page) backed by a **reusable Effect
service**. Search is the primitive — a query-in/cards-out service that other
flows (deck building, and later a recommendation engine) call. Recommendation is
explicitly a future *caller* of this service, not part of this build.

## Architecture — hybrid retrieval

Four modalities, fused with weights into one rank:

| Modality | Source | Job |
|---|---|---|
| **Dense** | Vertex text embeddings over card text | fuzzy / semantic recall |
| **Sparse** | `searchTokens` (pre-tokenized) | exact term match, scored by weighted token overlap |
| **Structured** | `card_functions` + card attributes | exact facts — hard filters |
| **Usage** | `archetype_profiles` | context boost ("in Dragapult 48%") |

Fusion: **hardcoded global weights** (`dense` primary, `structured` close behind,
`sparse`/`usage` as boosters) plus a **per-query tilt** from the LLM parse when a
query is clearly dominated by one modality.

## Embeddings

- **Scope:** Standard-only (H-on), ~2,500 cards → ~7.5MB of 768-dim vectors.
- **Durable storage:** a single GCS blob (the whole `cardId → vector` matrix),
  not per-card docs.
- **Query-time:** load the blob into memory at instance startup; **brute-force
  cosine** in-memory (milliseconds at this scale). No managed vector store — ANN
  indexes exist for 1M+ vectors, and cards never get there.
- **Refresh:** batch-embed — embed the Standard pool once, then embed *only new
  cards* on set release and rewrite the blob. **Never re-embed the existing
  corpus** (text is errata-stable; taxonomy/meta changes never touch the vector).

## Taxonomy

16-function seed vocabulary. The unit is a **relation**, not a noun:

```
function (verb) × target (object) × source (form) × scope + primary flag + strength
```

| function | target | source | scope | example |
|---|---|---|---|---|
| draw | — | ability / attack / supporter | draw-N · to-size · discard | Dudunsparce, Drakloak, Lillie's, Gwynn, Bibarel |
| tutor | pokemon · supporter · item · tool · stadium · energy · trainer | ability / item / supporter | — | Meowth ex, Poké Pad, Secret Box, Petrel, Earthen Vessel |
| accel | energy | item / supporter / ability | generic · type | Crispin, Glass Trumpet, Dark Patch, Chien-Pao |
| recover | pokemon · energy · trainer | item / supporter | to-hand · to-deck | Night Stretcher, Energy Recycler, Lana's Aid |
| heal | damage | item / supporter / ability | active · bench · all | Jumbo Ice Cream, Wally's, AZ's |
| gust | opponent-pokemon | supporter / item | bench→active | Boss's Orders, Counter Catcher |
| pivot | own-pokemon | item / supporter / tool / ability | active↔bench | Switch, Air Balloon, Latias ex |
| lock | item · ability · retreat | attack / stadium / ability | — | Budew, Watchtower |
| hand-disrupt | opponent-hand | supporter / item | shuffle · reset | Iono, Judge, Unfair Stamp |
| energy-deny | opponent-energy | item / attack | discard | Enhanced Hammer, Crushing Hammer |
| mill | opponent-deck | supporter / attack | discard | Xerosic's Machinations |
| spread | bench | attack / ability | counters | Dragapult ex, Froslass |
| boost | own-damage | tool / supporter | — | Binding Mochi, Black Belt's Training, Brave Bangle |
| condition | special-condition | attack / ability | poison · burn · sleep · confuse · paralyze | Pecharunt ex |
| protect | bench · damage | stadium / ability | bench · damage-reduction | Battle Cage, Manaphy |
| ramp | energy-provide | ability / energy | — | Meganium (Wild Growth), Neo Upper Energy |

- **Primary function:** each card has one primary (highest-`strength`) tag — its
  "main attribute" — plus secondary tags. Primary drives ranking and is the
  badge shown most prominently in the UI.
- This is the seed; the review loop grows the vocabulary over time.

## Classification (lazy, hybrid)

- **Manual seed** — the 16 functions + the obvious cards (the session's
  hand-classified set) become ground truth.
- **LLM long-tail** (Gemini) with a **confidence gate** — classify on demand,
  emit per-tag confidence, flag low-confidence tags.
- **Usage corroboration** — `archetype_profiles` inclusion (a 96%-inclusion draw
  engine in a draw-heavy deck) confirms a tag for free.
- **Lazy + cached** — classify on first query, cache in Firestore. No upfront
  classification of the whole pool.
- **Review surface:** a CLI loop (`pnpm ops cards --review-functions`) prints
  low-confidence tags in batches for eyeball-and-fix; a web surface later.

## Query flow

1. **LLM query-understanding pass** (same Gemini infra + taxonomy vocabulary):
   free text → `{ functions, attributes, freeTextForVector }`.
2. **Retrieval:** dense (vector over `freeTextForVector`) + sparse (token
   overlap) + structured (function/attribute filters).
3. **Fusion:** hardcoded weights + per-query tilt.
4. **Rank:** usage boost (`usageArchetype`).

## UI (Toolbelt)

`/toolbelt/card-search`: a free-text box up top, collapsible facets (function /
type / stage / rulebox / HP), and results that show **why they matched** —
primary-function badge prominent, secondary badges smaller, a usage line ("in
Dragapult 48%"), and a link to card detail. Explainability is the trust layer and
doubles as a sanity-check surface for the classifier.

## Data models

### `card_functions` (Firestore)

```
cardId: string
entries: {
  function:  // one of the 16 seed verbs
  target:    // enum (see table), null when N/A
  source:    // "ability" | "attack" | "item" | "supporter" | "stadium" | "tool" | "pokemon" | "energy"
  scope:     // enum (see table), null when N/A
  primary:   boolean       // true for the single highest-strength entry
  strength:  number        // 0..1
  confidence: number       // LLM confidence; gates the review loop
}[]
classifiedAt: ISO8601
```

Replaces/extends `card_roles`. Legacy `CardClassifier` stays until migration.

### Embeddings (GCS blob)

A single GCS object: `cardId → number[768]`. Loaded into memory at service
startup. Rewritten only when new cards are embedded (set release).

## Service interfaces (Effect)

```ts
// @pokedojo/CardFunctionSearch
interface CardFunctionSearch {
  search: (query: CardFunctionQuery) =>
    Effect.Effect<CardFunctionResult[], CardFunctionSearchError>;
}

interface CardFunctionQuery {
  text?: string;
  functions?: readonly { function: string; target?: string }[];
  attributes?: {
    category?: "pokemon" | "trainer" | "energy";
    stage?: "basic" | "stage1" | "stage2" | null;
    type?: string;
    hpMin?: number; hpMax?: number;
    retreatMax?: number;
    rulebox?: boolean;
  };
  evolveFrom?: string;
  dexId?: number;
  regMarkMin?: string;         // default "H"
  usageArchetype?: string;     // rank boost
  limit?: number;
}

// @pokedojo/CardFunctionQueryParser  (LLM query-understanding)
interface CardFunctionQueryParser {
  parse: (text: string) =>
    Effect.Effect<
      { functions: readonly { function: string; target?: string }[];
        attributes: Partial<CardFunctionQuery["attributes"]>;
        freeTextForVector: string },
      ParserError
    >;
}

// @pokedojo/CardFunctionClassifier  (lazy, cached)
interface CardFunctionClassifier {
  classify: (cardId: string) => Effect.Effect<CardFunctionEntry[], ClassifierError>;
}
```

## Open questions (minor — resolve during implementation)

- Exact global weight values (`dense`/`sparse`/`structured`/`usage`) — start
  sane, tune by hand, learn from click data later.
- Web review surface (CLI first).
- Where the batch-embed step lives (a small ingest transformer vs. a scheduled
  job) — implementation detail.

## Out of scope

- Deck recommendation engine (future caller of the search service).
- Full corpus (Standard-only first; expanding means re-embedding the added
  corpus, which is cheap — not a backfill of the existing vectors).
- Managed vector store (brute-force is sufficient at card scale).
- Replacing `CardSearch` (token search) — function search is additive;
  `searchTokens` is reused as the sparse modality.

## Data sources

- `cards` — text, attributes, `evolveFrom`, `dexId`
- `card_functions` — new (seeded from `card_roles` + manual classification)
- `archetype_profiles` — usage/context join
- GCS blob — embeddings (new)
