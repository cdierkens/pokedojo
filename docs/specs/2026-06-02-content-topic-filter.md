# Content Topic Filter — Technical Spec

**Issue:** Untracked (follow-up to #104)
**Date:** 2026-06-02
**Status:** Draft

## Problem

The newsletter pipeline ingests content from sources that also publish about
non-TCG games (Pokémon Pocket, Digimon, Yu-Gi-Oh!, etc.). There is currently
no filtering at any layer — off-topic items reach BigQuery, pollute clustering,
and can appear in the final newsletter.

## Design

Two-layer filtering:

1. **Deterministic blocklist** — a shared module that all sources call before
   writing to BigQuery. Fast, testable, no API cost.
2. **LLM prompt gate** — explicit rejection rules in the cluster and rank
   prompts catch borderline items that pass the blocklist.

## Scope

### In Scope

- Centralized `content-filter.ts` module with `isOnTopic()` function
- Integration into all source adapters (Reddit, YouTube VOD, YouTube Community,
  PokéBeach, Pokemon.com)
- Cluster prompt update (reject rule + `rejected` field in schema)
- Rank prompt safety-net instruction
- Logging of blocked items with reason
- Unit tests for filter + updated prompt behavior

### Out of Scope

- Retroactive cleanup of off-topic items already in BigQuery
- Per-creator allowlists (future enhancement)
- Configurable blocklist via UI/Firestore (future enhancement)

## Module: `apps/ingest/src/content-filter.ts`

### Interface

```typescript
export interface TopicFilterResult {
  readonly pass: boolean;
  readonly reason?: string;
}

export function isOnTopic(title: string): TopicFilterResult;
```

### Blocklist Terms (case-insensitive, word-boundary matched)

**Block:**
- `pocket` — BUT only when NOT adjacent to "live" (i.e., "tcg pocket" blocks, "pocket monsters" is fine contextually but we block it since the game is literally called "Pokémon TCG Pocket")
- `digimon`
- `yu-gi-oh`, `yugioh`
- `mtg`, `magic the gathering`, `magic: the gathering`
- `hearthstone`
- `one piece` (One Piece Card Game)
- `flesh and blood`
- `lorcana`
- `vanguard` (Cardfight!! Vanguard)

**Allow (override blocklist):**
- `tcg live`, `ptcgo`, `pokemon tcg online` — these refer to the official
  digital client for the physical TCG

### Logic

```
1. Normalize title to lowercase
2. Check allowlist patterns first — if any match, return { pass: true }
3. Check blocklist patterns — if any match, return { pass: false, reason }
4. Default: { pass: true }
```

### Edge Cases

| Title | Result | Reason |
|-------|--------|--------|
| "Gardevoir ex Wins NAIC" | pass | No blocklist match |
| "Pokemon TCG Pocket New Set Reveal" | block | "pocket" matched |
| "Pokemon TCG Live Patch Notes" | pass | "tcg live" allowlisted |
| "Digimon vs Pokemon Meta Comparison" | block | "digimon" matched |
| "Yu-Gi-Oh! Players Try Pokemon TCG" | block | "yu-gi-oh" matched |
| "Lorcana Set 5 Review" | block | "lorcana" matched |
| "Best TCG Games 2026" | pass | No blocklist match (LLM gate handles) |

## Source Integration

Each source adapter calls `isOnTopic(item.title)` after fetching items but
before writing to BigQuery. If `pass === false`, the item is logged and skipped.

**Affected sources:**
- `reddit-posts-source.ts` — filter after `filterPosts()`
- `youtube-vod-source.ts` — filter after title regex match
- `youtube-community-source.ts` — filter after discovery
- `pokebeach-article-source.ts` — filter after scrape
- `pokemon-news-source.ts` — filter after fetch

**Not affected:**
- `limitless-*` sources — already filtered by `game=PTCG` URL param
- `tcgdex-card-source.ts` — only fetches legal TCG cards

### Logging

```typescript
Effect.logInfo(`Blocked off-topic item: "${item.title}" (reason: ${result.reason})`)
```

## LLM Prompt Updates

### Cluster Prompt (Pass 1)

Add to system prompt rules:

```
- If a cluster's topic is NOT about competitive Pokémon TCG (physical card game
  or TCG Live/PTCGO), mark it with "rejected": true
- Excluded topics: Pokémon TCG Pocket, Digimon, Yu-Gi-Oh!, MTG, Hearthstone,
  Lorcana, One Piece Card Game, or any non-Pokémon-TCG card game
- Items that mention other games only as comparison to TCG are acceptable
```

Update `ClusterResponseSchema` to include optional `rejected` field:

```typescript
// In cluster schema
readonly rejected?: boolean;
```

After clustering, filter out rejected clusters before passing to rank.

### Rank Prompt (Pass 2)

Add safety-net rule:

```
- Do NOT select any cluster whose topic is about a non-TCG card game
  (Pokémon Pocket, Digimon, Yu-Gi-Oh!, etc.). Skip them entirely.
```

## Testing Strategy

### Unit Tests: `content-filter.test.ts`
- All blocklist terms produce `{ pass: false, reason }`
- Allowlist overrides blocklist (e.g., "tcg live" with "pocket" nearby)
- Clean titles pass
- Case-insensitive matching
- Word-boundary matching (e.g., "rocket" doesn't match "pocket")

### Integration: Source tests
- Verify source adapters skip items that fail `isOnTopic()`
- Verify blocked items are logged

### LLM prompt: Cluster test
- Verify rejected clusters are stripped before ranking
- Schema accepts `rejected: true` field

## Error Types

None new — `isOnTopic` is pure and synchronous. Source-level errors remain
unchanged.

## Migration

None required. Filter applies to future ingestion runs only.
Existing BigQuery data is unaffected.
