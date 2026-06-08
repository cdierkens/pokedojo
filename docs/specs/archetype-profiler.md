# Archetype Profiler — Behavioral Spec

## Overview

A transform pipeline that computes archetype-aware card cluster profiles from tournament decklists, enabling the Deck Health Auditor to provide strategic recommendations grounded in competitive data.

## Problem

The Deck Health Auditor needs to tell users "your deck is missing X because it serves Y strategic purpose in this archetype." This requires:

1. Knowing what cards winning players run in each archetype
2. Understanding which cards form functional groups (clusters)
3. Labeling those clusters with strategic meaning

Existing data: 5,700+ decklists from official Pokemon Play events (Regionals + Special Events) with archetype labels, placements, and full card arrays.

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Role system | Hybrid: Basil generic roles + archetype-specific clusters | Beginners get simple health bars; competitive players get meta-aware analysis |
| Computation | Transform pipeline (3 passes) | Fits existing `apps/ingest` transform framework |
| Clustering | Co-occurrence lift | Proved effective in analysis — surfaces functional card groups |
| Labeling | LLM (Gemini) with card texts + archetype context | Produces strategic insights ("spreads damage for multi-KOs") not just mechanics |
| Weighting | Dual-axis: placement performance × temporal recency | Surfaces what the best players run RIGHT NOW |
| Format scope | Pipeline param `formatStart` date | Clean boundary, updated on rotation (~yearly) |
| Archetype matching | Signature-card detection from core cards | Fast, interpretable, correct for 90%+ of competitive decks |
| Sink | Firestore `archetype_profiles` collection | Fast reads in web app loaders, matches existing patterns |
| UX | `/toolbelt/deck-audit` route, paste PTCGL format | Mirrors existing deck-check UX, sibling route |

## Pipeline: `archetype-profiler`

### Input Query

```
source: "limitless"
content_type: "deck_list"
since: formatStart param (or watermark)
```

### Pass 1: Filter & Weight

**Input:** Raw decklist items from BQ
**Output:** Weighted decklist items (same shape + `weight` field)

Logic:
1. Filter by format boundary: `tournament_date >= formatStart`
2. Compute placement weight: `1 / log2(placement + 1)`
3. Compute recency weight: `2^(-days_since_tournament / halfLife)`
   - `halfLife` default: 60 days (configurable via pipeline params)
4. Final weight: `placement_weight × recency_weight`
5. Discard archetypes with < 20 total weighted lists (insufficient signal)

**Output enrichment:** Each item gains `weight: number` and passes through.

### Pass 2: Cluster

**Input:** Weighted decklist items from Pass 1
**Output:** `ArchetypeClusterResult[]`

Logic per archetype:
1. **Core extraction** — Cards appearing in 90%+ of weighted lists → `coreCards[]`
2. **Signature detection** — Pokemon in `coreCards` that are unique to this archetype (not in 5+ other archetypes' cores) → `signatureCards[]`
3. **Variable card identification** — Cards in 15-85% weighted inclusion (not core, not ultra-rare)
4. **Co-occurrence lift** — For each pair of variable cards:
   - `lift = P(A∩B) / (P(A) × P(B))` (weighted by list weights)
   - Pairs with lift > 2.0 indicate strong co-occurrence
5. **Cluster formation** — Connected components in the lift graph (cards linked transitively through high-lift pairs)
6. **Cluster stats** — Per cluster: weighted inclusion rate, average copies, member cards

Output shape:
```typescript
interface ArchetypeClusterResult {
  archetype: string;
  clusters: CardCluster[];
  coreCards: CoreCard[];
  metaShare: number; // from meta_snapshot data
  signatureCards: string[];
  totalWeightedLists: number;
}

interface CardCluster {
  avgInclusion: number; // weighted
  cards: ClusterCard[];
  id: string; // deterministic hash
}

interface ClusterCard {
  avgCopies: number;
  category: "energy" | "pokemon" | "trainer";
  name: string;
  weightedInclusion: number;
}

interface CoreCard {
  avgCopies: number;
  category: "energy" | "pokemon" | "trainer";
  name: string;
  weightedInclusion: number; // 0.9+
}
```

### Pass 3: LLM Label

**Input:** `ArchetypeClusterResult[]` from Pass 2
**Output:** `ArchetypeProfile[]` (clusters now have `role` labels)

Logic per cluster:
1. Fetch card texts from Firestore `cards` collection (TCGdex data)
2. Construct prompt:
   - Archetype name + its core cards
   - Cluster's cards with their texts/abilities
   - Ask: "What strategic role does this group of cards serve in this deck's game plan? One sentence describing the behavioral purpose, not just the mechanic."
3. Parse response → `cluster.role: string`

Confidence handling:
- If LLM response is vague/uncertain → `cluster.role = null` (UI falls back to data display)
- If card texts unavailable → skip labeling for that cluster

Output shape:
```typescript
interface ArchetypeProfile {
  archetype: string;
  clusters: LabeledCluster[];
  coreCards: CoreCard[];
  formatWindow: string; // "2026-02-28/2026-06-06"
  lastUpdated: string; // ISO timestamp
  metaShare: number;
  signatureCards: string[];
  totalWeightedLists: number;
}

interface LabeledCluster {
  avgInclusion: number;
  cards: ClusterCard[];
  id: string;
  role: string | null; // LLM-generated strategic label
}
```

### Sink

Writes to Firestore collection `archetype_profiles`.
Document ID: archetype name slugified (e.g., `dragapult-dusknoir`).
Overwrites on each run (profiles are fully recomputed).

### Watermark

Standard transform watermark in `transformer_runs/archetype-profiler`.
Tracks `lastWatermark` = newest `ingested_at` processed.

### Schedule

Weekly (Sundays) or on-demand after new tournament data lands.
Cron: `0 6 * * 0` (6am UTC Sundays)

## Archetype Matcher (packages/logic)

Pure function — no side effects.

```typescript
function matchArchetype(
  decklist: ParsedDecklist,
  profiles: ArchetypeProfile[],
): ArchetypeMatch | null
```

Logic:
1. Extract all Pokemon names from user's decklist
2. For each profile, check if ALL `signatureCards` are present in the decklist
3. If exactly one match → return it
4. If multiple matches → pick the one with highest signature overlap
5. If no match → return null (falls back to generic audit)

Output:
```typescript
interface ArchetypeMatch {
  archetype: string;
  confidence: "exact" | "partial";
  profile: ArchetypeProfile;
}
```

## Auditor Logic (packages/logic)

Pure function that compares a user's decklist against a matched profile.

```typescript
function auditDeck(
  decklist: ParsedDecklist,
  profile: ArchetypeProfile,
): DeckAudit
```

Output:
```typescript
interface DeckAudit {
  archetype: string;
  clusterAnalysis: ClusterAuditItem[];
  coreMissing: CoreMissingItem[];
  unusualCards: UnusualCardItem[];
}

interface ClusterAuditItem {
  cluster: LabeledCluster;
  missingCards: { name: string; recommendedCopies: number }[];
  present: boolean; // does the deck run this cluster?
  status: "complete" | "partial" | "missing";
}

interface CoreMissingItem {
  expectedCopies: number;
  name: string;
  reason: string; // "100% of winning lists run 4 copies"
}

interface UnusualCardItem {
  name: string;
  note: string; // "Only 3% of lists include this — tech choice?"
}
```

## Web Route: `/toolbelt/deck-audit`

### UX Flow

1. User pastes PTCGL decklist into textarea
2. Submit → action parses deck, matches archetype, fetches profile, runs audit
3. Results show:
   - **Archetype match** banner (or "no match — showing generic audit")
   - **Core check** — missing essential cards with copy recommendations
   - **Cluster analysis** — each cluster with role label, status (complete/partial/missing)
   - **Unusual cards** — cards not typically seen in this archetype

### Action (server-side)

```
parse decklist → match archetype → fetch profile from Firestore → audit → return results
```

Dependencies: `parseDecklist` (existing), archetype matcher (new), Firestore read (existing pattern).

### No-match fallback

If archetype can't be identified, show generic Basil role audit:
- Count draw supporters, search items, gust effects, recovery
- Compare against Basil benchmarks (8-12 draw, 4+ search, etc.)
- This is the "beginner" path — always available regardless of archetype

## Weighting Formulas

### Placement Weight
```
placementWeight(p) = 1 / log2(p + 1)
```
| Placement | Weight |
|-----------|--------|
| 1st | 1.000 |
| 4th | 0.431 |
| 8th | 0.315 |
| 32nd | 0.198 |
| 64th | 0.166 |
| 128th | 0.143 |
| 256th | 0.125 |

### Recency Weight
```
recencyWeight(daysSinceTournament, halfLife=60) = 2^(-daysSinceTournament / halfLife)
```
| Days Ago | Weight |
|----------|--------|
| 0 | 1.000 |
| 30 | 0.707 |
| 60 | 0.500 |
| 90 | 0.354 |
| 120 | 0.250 |

### Combined Weight
```
weight = placementWeight × recencyWeight
```

## Pipeline Parameters

| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `formatStart` | string (ISO date) | `"2025-09-01"` | Start of current Standard format window |
| `halfLife` | number (days) | `60` | Recency decay half-life |
| `minWeightedLists` | number | `20` | Minimum weighted lists for archetype to qualify |
| `liftThreshold` | number | `1.5` | Minimum lift for co-occurrence pair to form cluster edge |
| `coreThreshold` | number | `0.85` | Minimum weighted inclusion for "core" classification |
| `minInclusion` | number | `0.10` | Minimum inclusion to be considered a "variable" card |
| `maxInclusion` | number | `0.90` | Maximum inclusion to be considered a "variable" card |
| `force` | boolean | `false` | Run even if watermark is recent |

## Out of Scope

- Card text embeddings / semantic search
- Real-time updates (pipeline runs on schedule)
- Historical format profiles (only current Standard)
- Matchup-specific recommendations ("against Dragapult, run X")
- Deck building suggestions (this is audit, not generation)

## Dependencies

- Existing: `parseDecklist`, `CardRepository`, Firestore client, BQ reader, Gemini service
- New: archetype matcher, audit engine, cluster algorithm, profile Firestore collection

## Testing Strategy

- **Unit tests** in `packages/logic`: matcher, auditor, cluster formation (pure functions)
- **Pipeline integration tests** in `apps/ingest`: mock BQ data → verify profile output shape
- **E2E test**: paste known Dragapult Dusknoir list → verify correct archetype match + cluster display
