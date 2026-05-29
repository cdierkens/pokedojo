# Context Grounding for Decision Trainer Pipeline

**Status:** Draft  
**Date:** 2026-05-29  
**Depends on:** Pipeline Orchestrator (2026-05-28)

## Problem

The LLM hallucinates card IDs during scenario generation because it has no
authoritative card data in context. This produces invalid `cardId` values
(wrong set codes, wrong collector numbers, fabricated IDs) that cause 404s
when rendering card images.

**Root cause:** The pro-replay pass tells the LLM "use cardIds from the
provided decklists" — but those decklists themselves can contain
LLM-hallucinated IDs from earlier passes.

## Solution

Inject verified, real-world card data into the LLM context using Vertex AI's
explicit context caching. Constrain the LLM to a **closed-world assumption**:
only the cards in the two verified tournament decklists exist in this match.

> Players cannot change a deck once it's submitted to a tournament.
> Therefore: if a card is played, it MUST be one of the 120 cards across both
> decklists.

## Architecture

### Pipeline Flow (Updated)

```
Pass 0 (extraction)
    ↓ outputs: player names, tournament_id, turns, game events
Resolve Context (interstitial step — NOT an LLM pass)
    ↓ outputs: Vertex AI cache name, resolved decklists
Pass 1 (annotation) — uses cached context
    ↓
Pass 2 (pro-replay) — uses cached context
    ↓
Sink (Firestore, status: draft)
```

### Resolve Context Step

Runs between Pass 0 and Pass 1. Purely data-fetching — no LLM call.

1. Read extraction output (player names, tournament_id)
2. Query BQ `raw_items` for matching decklists:
   ```sql
   SELECT content FROM raw_items
   WHERE source = 'limitless'
     AND type = 'deck_list'
     AND JSON_VALUE(metadata, '$.tournament_id') = @tournamentId
     AND JSON_VALUE(metadata, '$.player') IN (@player1, @player2)
   ```
3. If NOT found → fail with `DecklistNotFoundError` (no on-demand fetch)
4. Hydrate each card with full metadata from Firestore `cards` collection
5. Load static glossary from Firestore `glossary` collection
6. Filter card nicknames map to only cards present in these decklists
7. Create Vertex AI explicit context cache
8. Store cache name + resolved decklist summary in pipeline intermediates

### Failure Mode

If decklists cannot be resolved from BQ, the unit fails with
`DecklistNotFoundError`. The operator must ensure the Limitless decklist
source has synced the relevant tournament before re-dispatching.

No fallback. No on-demand fetching. No proceeding with ungrounded context.

## Context Cache Structure

One Vertex AI explicit cache per pipeline run (all items in a run share the
same match/decklists).

```
[VERTEX AI EXPLICIT CONTEXT CACHE]
│
├── Section 1: TCG Glossary
│   ├── Mechanic terms (gust, spread, bench snipe, prize trade, whiff, etc.)
│   ├── Card-as-verb patterns (Iono'd, Judge'd, boss'd, N'd, etc.)
│   └── Format concepts (two-prizer, Rule Box, single-prizer, basic rule, etc.)
│
├── Section 2: Card Nicknames (filtered to this match's cards)
│   └── { "Charizard ex": ["Zard", "Char"], "Giratina VSTAR": ["Tina"], ... }
│
└── Section 3: Decklists (full card metadata)
    ├── Player 1 Deck (60 cards)
    │   └── For each: name, cardId, types, HP, abilities, attacks,
    │       weakness, retreat, regulation mark
    └── Player 2 Deck (60 cards)
        └── Same schema
```

**Estimated size:** ~30K tokens (120 unique cards × ~250 tokens each + glossary)

### Cache Configuration

- **Model:** Same as pipeline passes (gemini-2.5-pro or gemini-2.5-flash)
- **TTL:** 1 hour (sufficient for all passes in a run to complete)
- **Scope:** Pipeline run level (one cache shared by all items in the run)

### System Instruction in Cache

The cache includes a system instruction that establishes the closed-world
constraint:

```
You are analyzing a Pokémon TCG tournament match. The ONLY cards that can
appear in this game are listed below. Both players submitted these exact
60-card decklists before the tournament began — no substitutions are possible.

When identifying cards played, drawn, or referenced:
- ONLY use cardIds from the provided decklists
- If you cannot confidently match a card to a decklist entry, flag it as
  "unresolved" rather than guessing
- Use the glossary terms to correctly interpret commentary shorthand

NEVER invent card IDs. NEVER use card IDs not present in these decklists.
```

## Vertex AI Context Cache API

### Create Cache (in Resolve Context step)

```
POST https://{region}-aiplatform.googleapis.com/v1/projects/{project}/locations/{region}/publishers/google/models/{model}/cachedContents

{
  "displayName": "dt-run-{runId}",
  "model": "publishers/google/models/{model}",
  "systemInstruction": { "parts": [{ "text": "..." }] },
  "contents": [{
    "role": "user",
    "parts": [{ "text": "{glossary + nicknames + decklists as structured text}" }]
  }],
  "ttl": "3600s"
}
```

Returns: `{ "name": "projects/.../cachedContents/{cacheId}", ... }`

### Use Cache (in Pass 1 and Pass 2)

```
POST https://{region}-aiplatform.googleapis.com/v1/projects/{project}/locations/{region}/publishers/google/models/{model}:generateContent

{
  "cachedContent": "projects/.../cachedContents/{cacheId}",
  "contents": [{ "role": "user", "parts": [{ "text": "{pass-specific prompt}" }] }],
  "generationConfig": { ... }
}
```

**Note:** When `cachedContent` is set, `systemInstruction` and cached
`contents` must NOT be repeated in the request body — they come from the
cache.

### Delete Cache (cleanup, optional)

```
DELETE https://{region}-aiplatform.googleapis.com/v1/{cacheName}
```

Called after pipeline run completes (or rely on TTL expiry).

## GeminiService Extension

Add a new method to `GeminiServiceApi`:

```typescript
interface GeminiServiceApi {
  // ... existing methods ...

  /**
   * Create an explicit context cache for a pipeline run.
   * Returns the cache resource name for use in subsequent calls.
   */
  readonly createContextCache: (options: {
    contents: string;
    displayName: string;
    model: "gemini-2.5-flash" | "gemini-2.5-pro";
    systemInstruction: string;
    ttlSeconds?: number;
  }) => Effect.Effect<string, GeminiApiError | GeminiAuthError>;

  /**
   * generateContent using a cached context (no system prompt in request).
   */
  readonly generateWithCache: (options: {
    cacheName: string;
    jsonMode?: boolean;
    maxOutputTokens?: number;
    model: "gemini-2.5-flash" | "gemini-2.5-pro";
    prompt: string;
  }) => Effect.Effect<string, GeminiApiError | GeminiAuthError>;

  /**
   * Delete a context cache (cleanup).
   */
  readonly deleteContextCache: (options: {
    cacheName: string;
  }) => Effect.Effect<void, GeminiApiError | GeminiAuthError>;
}
```

## Data Models

### Glossary Entry (Firestore: `glossary/{id}`)

```typescript
interface GlossaryEntry {
  readonly id: string;           // kebab-case slug: "gusting", "prize-trade"
  readonly term: string;         // Display name: "Gusting"
  readonly definition: string;   // User-facing definition
  readonly category: "mechanic" | "card-verb" | "format" | "slang";
  readonly aliases: string[];    // Alternative forms: ["gust", "gusted", "gust effect"]
  readonly relatedCards?: string[]; // Cards that perform this action
  readonly examples?: string[];  // Example usage in commentary
}
```

**Dual use:**
- Pipeline: bulk-read all entries → format for LLM cache
- Web app: query by category, render as browsable glossary page

### Card Nicknames (Firestore: `card_nicknames/{cardId}`)

```typescript
interface CardNickname {
  readonly cardId: string;       // TCGdex card ID
  readonly canonicalName: string; // Full card name
  readonly nicknames: string[];  // Known shortened forms
}
```

**Alternatively:** This could be a simple map in a static file
(`card-nicknames.ts`) since it's maintained manually and changes infrequently.
The pipeline reads it at build time.

### Resolved Context (stored in pipeline intermediates)

```typescript
interface ResolvedContext {
  readonly cacheName: string;    // Vertex AI cache resource name
  readonly player1: {
    readonly name: string;
    readonly deckCards: readonly CardMetadata[];
  };
  readonly player2: {
    readonly name: string;
    readonly deckCards: readonly CardMetadata[];
  };
  readonly glossaryTermCount: number;
  readonly nicknameCount: number;
}

interface CardMetadata {
  readonly cardId: string;
  readonly name: string;
  readonly types: readonly string[];
  readonly hp: number | null;
  readonly abilities: readonly { name: string; effect: string }[];
  readonly attacks: readonly { name: string; damage: string; effect: string; cost: string[] }[];
  readonly weakness: string | null;
  readonly retreatCost: number;
  readonly regulationMark: string | null;
}
```

## Pipeline Orchestrator Integration

The Resolve Context step is implemented as a special interstitial in the
pipeline orchestrator — not a numbered pass, but a required gate between
Pass 0 output and Pass 1 dispatch.

### In the Pipeline Worker (Task 6 from orchestrator spec):

```
After Pass 0 completes:
  1. Worker reads Pass 0 output (extraction)
  2. Worker invokes ResolveContext service
  3. ResolveContext queries BQ, hydrates cards, creates cache
  4. Worker stores ResolvedContext in intermediates
  5. Worker enqueues Pass 1 (which reads cache name from intermediates)
```

### Pass 1 and Pass 2 changes:

- Instead of `GeminiService.generateContent(...)`, call
  `GeminiService.generateWithCache({ cacheName, prompt })`
- Remove decklist injection from `buildProReplayPrompt()` (it's in the cache)
- Prompts become simpler: just the per-item data (extraction/annotation output)

## New Services

### `ContextResolver` (Effect Service)

```typescript
interface ContextResolverApi {
  /**
   * Resolve decklists + glossary → create Vertex AI context cache.
   * Called once per pipeline run, after Pass 0.
   */
  readonly resolve: (params: {
    player1: string;
    player2: string;
    tournamentId: string;
    runId: string;
    model: "gemini-2.5-flash" | "gemini-2.5-pro";
  }) => Effect.Effect<
    ResolvedContext,
    DecklistNotFoundError | CardHydrationError | GeminiApiError | GeminiAuthError
  >;

  /**
   * Cleanup: delete the context cache after run completes.
   */
  readonly cleanup: (cacheName: string) => Effect.Effect<void, GeminiApiError | GeminiAuthError>;
}
```

### Error Types

```typescript
class DecklistNotFoundError extends Data.TaggedError("DecklistNotFoundError")<{
  readonly player: string;
  readonly tournamentId: string;
  readonly message: string;
}> {}

class CardHydrationError extends Data.TaggedError("CardHydrationError")<{
  readonly cardId: string;
  readonly message: string;
}> {}
```

## Extraction Pass Output (Updated)

Pass 0 must now also extract tournament metadata for decklist matching:

```typescript
interface VodExtraction {
  // ... existing fields ...
  readonly match_metadata: {
    readonly player_a: string;
    readonly player_b: string;
    readonly tournament_id?: string;    // NEW — Limitless tournament ID if identifiable
    readonly tournament_name?: string;  // NEW — tournament name from title/commentary
    readonly winner?: string;
    // ... etc
  };
}
```

The extraction prompt should be updated to look for tournament identifiers in
the video title, description, and commentary.

## Fast-Follow: Glossary as Content Feature

The `glossary` Firestore collection is designed for dual use:

1. **Pipeline consumer:** Bulk-read at resolve time, format as LLM context
2. **Web app consumer:** Browsable glossary page for new players

Fast-follow work (separate spec):
- Glossary management UI (admin)
- Glossary page in The Lab (`/glossary`)
- Search/filter by category
- Link glossary terms from scenario explanations
- Seed initial entries from curated list

## Out of Scope

- On-demand Limitless fetching (fail-fast if not in BQ)
- Implicit context caching (using explicit for guaranteed behavior)
- Card image URL fixing (separate concern, already tracked)
- Glossary web UI (fast-follow)
- Card nickname crowdsourcing / user submissions

## Migration Path

1. **Phase 1:** Implement Resolve Context + GeminiService cache methods
2. **Phase 2:** Wire into pipeline orchestrator as interstitial
3. **Phase 3:** Seed glossary collection + card nicknames
4. **Phase 4:** Update Pass 1/2 prompts to remove inline decklists
5. **Phase 5:** Validate card ID accuracy on test runs

## Success Metrics

- **Card ID accuracy:** 100% of generated cardIds exist in verified decklists
- **Zero 404s:** All card images resolve (given correct URL formatting)
- **Cost reduction:** ~90% discount on repeated context tokens across passes
- **Cache hit rate:** 100% (explicit cache, guaranteed)
