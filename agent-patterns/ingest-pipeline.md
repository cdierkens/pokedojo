# Ingest Pipeline Architecture

## Overview

The ingest pipeline (`apps/ingest`) extracts structured training data from competitive Pokémon TCG VOD transcripts. It runs as a multi-pass transformer with shared context caching.

## Pipeline: `decision-trainer`

**File:** `apps/ingest/src/transform/decision-trainer/pipeline.ts`

```
BigQuery (raw_items) → Pass 1: Extraction → Pass 2: Annotation → Pass 3: Pro-Replay → Firestore
```

### Data Flow

1. **Input:** `raw_items` table in BigQuery where `content_type = 'vod_transcript'`
2. **Context Resolution:** Before passes run, the Context Grounding Hook resolves decklists + creates a Vertex AI cache
3. **Pass 1 (Extraction):** Raw transcript → structured turns with actions
4. **Pass 2 (Annotation):** Adds strategic analysis, sequencing audit, key decision points
5. **Pass 3 (Pro-Replay):** Generates interactive replay scenarios with board state snapshots
6. **Output:** `ProReplayScenario` documents written to Firestore

---

## Context Service (Critical — Shared by ALL Passes)

**Files:**
- `apps/ingest/src/context/context-resolver.ts` — Effect service
- `apps/ingest/src/context/context-grounding-hook.ts` — Bridge between pipeline worker and resolver
- `apps/ingest/src/context/format-context.ts` — Formats the context document
- `apps/ingest/src/context/decklist-source-firestore.ts` — Fetches decklists from Firestore

### What the Context Service Does

1. **Parses player names** from YouTube video title (`title-parser.ts`)
2. **Looks up tournament ID** from Firestore `videos` collection
3. **Fetches decklists** from Firestore (by tournamentId + player names) — returns `{ cardId, name, count, set }` per card
4. **Hydrates cards** with metadata (HP, attacks, abilities, weakness, retreat cost)
5. **Formats a context document** containing:
   - Both players' full decklists with TCGDex card IDs
   - Card nicknames mapped to canonical names
   - TCG glossary terms
6. **Creates a Vertex AI context cache** — returns `cacheName`
7. **Cache is shared** across all 3 passes via `PassContext.cacheName`

### What the LLM Sees in Every Pass

When `cacheName` is set, the LLM has the following cached in its context window:
- Full decklists with `cardId`, `name`, `set`, `count`, `attacks`, `abilities`, `hp`, `retreatCost`
- Card nickname mappings (e.g., "Draggy" → "Dragapult ex")
- TCG glossary (game mechanics terms)
- System instruction: "ONLY reference cards from the decklists. Use exact card IDs. NEVER hallucinate."

**This means: the LLM can produce `cardId` values in ANY pass, including extraction.**

---

## PassContext Shape

**File:** `apps/ingest/src/transform/types.ts`

```typescript
interface PassContext {
  cacheName?: string;        // Vertex AI context cache (decklists + glossary)
  decklists?: {              // Resolved card data (available when context resolved)
    playerA: { cardId: string; name: string }[];
    playerB: { cardId: string; name: string }[];
  };
  llm: GeminiServiceApi;     // LLM client (generateJson, generateWithCache, etc.)
  params: PipelineParams;    // Run params (force, since, etc.)
  passOutputs: Record<string, unknown[]>;  // Previous pass outputs by name
  rawItems?: RawItemRow[];   // Original BQ rows
  runId: string;
}
```

When `cacheName` exists, passes use `llm.generateWithCache()` which includes the cached context document automatically.

---

## Pipeline Worker (Orchestration)

**File:** `apps/ingest/src/pipeline/pipeline-worker.ts`

The worker:
1. Reads intermediates (previous pass outputs) from Firestore
2. Resolves context grounding (once per run, cached)
3. Builds `PassContext` with `cacheName`
4. Executes the pass
5. Stores output as intermediates for next pass

---

## Card Resolution Infrastructure

**Files:**
- `apps/ingest/src/transform/decision-trainer/decklist-parser.ts` — Parses decklists embedded in transcript markdown
- `apps/ingest/src/transform/decision-trainer/card-resolver.ts` — Resolves card names → `{ cardId, name }` using decklists

### decklist-parser.ts
- Parses lines like `4 Dreepy ASC 158` → `{ name: "Dreepy", cardId: "me02.5-158", count: 4 }`
- Maps set codes to TCGDex set IDs (e.g., `ASC` → `me02.5`)
- Returns `ParsedDecklists` with `playerA` and `playerB` arrays

### card-resolver.ts
- `resolveCardRef(name, decklists, playerSide)` → `{ cardId, name }`
- Matching strategy: exact → prefix → reverse-prefix → fallback (empty cardId)
- Used for post-processing when LLM emits names instead of IDs

---

## Passes in Detail

### Pass 1: Extraction (`pass-extraction.ts`)

- **Input:** `RawItemRow` (BQ row with transcript in metadata)
- **Output:** `VodExtraction` (turns with actions, match metadata)
- **Prompt:** `prompts/extraction.ts` — currently uses old 11-kind schema
- **Schema:** `ExtractionLLMResponseSchema` in `schemas.ts`

### Pass 2: Annotation (`pass-annotation.ts`)

- **Input:** `VodExtraction` (from Pass 1)
- **Output:** `VodAnnotation` (annotated turns + key decision points)
- **Prompt:** `prompts/annotation.ts` — adds Dojo Disciplines, sequencing audit
- **Note:** Preserves action array from extraction unchanged

### Pass 3: Pro-Replay (`pass-pro-replay.ts`)

- **Input:** `VodAnnotation` (from Pass 2)
- **Output:** `ProReplayScenario` (interactive replay with board states)
- **Prompt:** `prompts/pro-replay.ts` — already uses new taxonomy kinds (PLAY_ITEM, ATTACH_ENERGY, etc.) + cardIds
- **Uses:** `ctx.decklists` injected into prompt, expects LLM to emit cardIds

---

## Key Insight for Schema Changes

The pro-replay prompt (Pass 3) already uses the unified game action taxonomy vocabulary:
- `PLAY_POKEMON`, `PLAY_ITEM`, `PLAY_SUPPORTER`, `PLAY_TOOL`, `PLAY_STADIUM`
- `ATTACH_ENERGY`, `USE_ABILITY`, `RETREAT`, `ATTACK`, `PASS`

And it already requires `cardId` from the decklists in context.

**To align extraction (Pass 1), we only need to:**
1. Update the prompt text to use new `kind` vocabulary (the context cache already has decklists available)
2. Update `ActionSchema` to match the new shape
3. The LLM already has decklists in its context window — it can emit cardIds

---

## CLI Entry Points

- `src/scripts/run-decision-trainer.ts` — Full pipeline run (dispatch + process inline)
- Layers provide: `ContextResolverLive`, `DecklistSourceLive`, `GeminiServiceLive`, `BigQueryClientLive`, `FirestoreClientLive`
