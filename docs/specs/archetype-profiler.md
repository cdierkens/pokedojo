# Archetype Profiler — Behavioral Spec

## Overview

A transform pipeline that computes archetype profiles by grouping tournament decklists by their Limitless TCG variant labels, extracting core cards, signature cards, and variable cards per archetype. Enables the Deck Health Auditor to provide strategic recommendations grounded in competitive data.

## Problem

The Deck Health Auditor needs to tell users "your deck is missing X because Y% of winning decks run it." This requires:

1. Knowing what cards winning players run in each archetype variant
2. Identifying core cards (high-inclusion staples) per variant
3. Detecting unusual cards that deviate from the meta

Existing data: 5,700+ decklists from official Pokemon Play events with variant labels, placements, and full card arrays.

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Role system | Hybrid: Basil generic roles + archetype-specific core/variable cards | Beginners get simple health bars; competitive players get meta-aware analysis |
| Computation | Transform pipeline (2 passes) | Fits existing `apps/ingest` transform framework |
| Grouping | Limitless variant labels (scraped with `variants=true`) | Authoritative taxonomy, no need to re-discover archetypes |
| Profile computation | Weighted inclusion per variant, core/variable card extraction | Fast, deterministic, no LLM dependency |
| Weighting | Dual-axis: placement performance × temporal recency | Surfaces what the best players run RIGHT NOW |
| Format scope | Auto-detected from Limitless /decks page header | No hardcoded format — updates automatically on rotation |
| Archetype matching | Signature-card detection + weighted core card overlap | Fast, interpretable, correct for 90%+ of competitive decks |
| Sink | Firestore `archetype_profiles` collection | Fast reads in web app loaders, matches existing patterns |
| UX | `/toolbelt/deck-audit` route, paste PTCGL format; `/toolbelt/workshop` searchable combobox | Mirrors existing deck-check UX, sibling route |

## Pipeline: `archetype-profiler`

### Input Query

```
source: "limitless"
content_type: "deck_list"
dedupBySourceItem: true
limit: 50000
useWatermark: false
```

### Pass 1: Filter & Weight

**Input:** Raw decklist items from BQ
**Output:** Weighted decklist items (same shape + `weight` field)

Logic:
0. Drop lists whose archetype is Limitless's unclassified bucket (`Other`/`Unknown`/empty)
1. Filter by format boundary: `tournament_date >= formatStart`
   - Window start resolves via `resolveFormatWindow`: explicit `formatStart` → rotation date for the
     detected `format`'s oldest set (`FORMAT_ROTATIONS`) → most recent known rotation ≤ today →
     rolling `windowDays` (90) with a warning. Never a set *release* date — TEF released 2024-03 but
     the TEF-onward format began at the 2026-04-10 rotation.
2. Compute placement weight: `1 / log2(placement + 1)`
3. Compute recency weight: `2^(-days_since_tournament / halfLife)`
   - `halfLife` default: 60 days (configurable via pipeline params)
4. Final weight: `placement_weight × recency_weight`
5. Discard archetypes with < 10 distinct decklists in the format window (`minDistinctLists`)
6. Propagate provenance fields (`event_tier`, `platform`, `player_count`, `tournament_id`, `tournament_url`) for downstream sample reporting

**Output enrichment:** Each item gains `weight: number` and passes through.

### Pass 2: Group by Variant

**Input:** Weighted decklist items from Pass 1
**Output:** `ArchetypeProfile[]`

Logic per variant:
1. **Group** — Items grouped by archetype label (from Limitless decklists)
2. **Core cards** — Cards in ≥85% of weighted lists → `coreCards[]` (with avg copies, weighted inclusion)
3. **Signature cards** — Pokemon in `coreCards` whose name matches tokens from the variant label (e.g., "Dragapult Dusknoir" → Dragapult, Dusknoir)
4. **Variable cards** — Cards in 10–85% weighted inclusion → `variableCards[]`
5. **Parent archetype** — Derived from the coarse archetype name for UI grouping
6. Filter variants with < 5 total weighted lists

Output shape:
```typescript
interface ArchetypeProfile {
  archetype: string;          // variant label, e.g. "Dragapult Dusknoir"
  variantName: string;        // same as archetype
  parentArchetype: string;    // coarse grouping, e.g. "Dragapult ex"
  coreCards: CoreCard[];
  signatureCards: string[];
  variableCards: VariableCard[];
  formatWindow: string;       // "2025-10-01/2026-08-11"
  lastUpdated: string;        // ISO timestamp
  sampleSize: number;         // distinct sourceItemId count
  tierBreakdown: Record<string, number>; // distinct lists by event_tier, null tier counted as official
  totalWeightedLists: number;
}

interface CoreCard {
  avgCopies: number;
  category: "energy" | "pokemon" | "trainer";
  name: string;
  weightedInclusion: number; // ≥0.85
}

interface VariableCard {
  name: string;
  inclusion: number;          // 0.10–0.85
  avgCopies: number;
}
```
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
Document ID: variant name slugified (e.g., `dragapult-dusknoir`).
Overwrites on each run (profiles are fully recomputed).

### Watermark

The pipeline sets `useWatermark: false` because the sink is full-replace and profiles must be recomputed from the full format window on every run. The input query deduplicates by `source_item_id` so repeated raw rows do not inflate profile counts.

### Schedule

Weekly (Sundays) triggered by Cloud Scheduler.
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
4. If multiple matches → tiebreak by weighted core card overlap (sum of `coreCard.weightedInclusion` for core cards also in decklist), then by `totalWeightedLists`
5. If no match → return null (falls back to generic audit)

Output:
```typescript
interface ArchetypeMatch {
  profile: ArchetypeProfile;
  matchScore: number;
}
```

## Auditor Logic (packages/logic)

Pure function that compares a user's decklist against a matched profile.

```typescript
function auditDeck(
  decklist: ParsedDecklist,
  match: ArchetypeMatch,
): DeckAuditResult
```

Output:
```typescript
interface DeckAuditResult {
  archetypeName: string;
  matchScore: number;
  missingCore: string[];
  unusualCards: string[];
  orphans: { name: string; reason: string }[];
}
```

- **missingCore**: Core cards (≥70% weighted inclusion) absent from decklist
- **unusualCards**: Cards not in `coreCards ∪ variableCards` (excluding basic energies)
- **orphans**: Pokemon in deck not in high-inclusion core cards

## Web Route: `/toolbelt/deck-audit`

### UX Flow

1. User pastes PTCGL decklist into textarea
2. Submit → action parses deck, matches archetype, fetches profile, runs audit
3. Results show:
   - **Archetype match** banner with variant name + parent archetype
   - **Core missing** — cards most winning lists run that are absent
   - **Unusual cards** — cards not typically seen in this archetype
   - **Orphan Pokemon** — Pokemon not in the archetype's core list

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
| `format` | string | — | Detected format label (e.g. `TEF-PBL`); resolves the window via `FORMAT_ROTATIONS` |
| `formatStart` | string (ISO date) | — | Explicit override for the window start |
| `windowDays` | number | `90` | Rolling window used only when no rotation date applies |
| `halfLife` | number (days) | `60` | Recency decay half-life |
| `minDistinctLists` | number | `10` | Minimum distinct decklists for archetype and variant groups to qualify |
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
