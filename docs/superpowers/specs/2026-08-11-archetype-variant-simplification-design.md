# Archetype Variant Simplification Design

## Summary

Replace the co-occurrence clustering + LLM-based archetype profiler with direct variant-level aggregation using Limitless TCG's authoritative labels. Add variant-aware scraping to the meta source, remove all hardcoded format references, and simplify the profile shape end-to-end.

## 1. Meta Scraper

**Before:**
```
GET https://limitlesstcg.com/decks?format=TEF-POR
→ ~15 collapsed archetypes, no variant detail
```

**After:**
```
GET https://limitlesstcg.com/decks?variants=true&show=100
→ ~45+ variant-level archetypes, format auto-detected from page
```

### URL construction (`meta-scraper.ts`)

- Remove `DEFAULT_FORMAT` constant
- Remove `format` from `FetchMetaOptions`
- URL is always `https://limitlesstcg.com/decks?variants=true&show=100`
- Parse the format string from the page HTML (it renders `Format: TEF-CRI` in the filter bar)
- Add `format: string` to `MetaDeck` interface

### Meta source (`limitless-meta-source.ts`)

- Remove `const FORMAT = "TEF-POR"`
- Write `format` from `MetaDeck` to BQ row metadata
- `getDiscoveryMetadata` returns `{ format: detectedFormat }` — dynamic, not hardcoded

### Tests

- `meta-scraper.test.ts`: update `SAMPLE_TABLE_HTML` to match `variants=true` page structure
- `limitless-meta-source.test.ts`: update format assertions

## 2. Format Auto-Detection

The meta scraper extracts the current format from the page header. This flows to:
- BQ `meta_snapshot` rows (metadata)
- `getDiscoveryMetadata()` for the run

Downstream consumers that currently hardcode `TEF-POR`:
- **Matchup source** (`limitless-matchup-source.ts`): remove `FORMAT_WINDOW`. The URL `play.limitlesstcg.com/decks/{slug}/matchups` works without any format param — data already defaults to current rotation. Write auto-detected format to BQ metadata for traceability.
- **Archetype profiler** (`pass-filter-weight.ts`): `formatStart` currently filters decklists before `"2025-09-01"`. With the format now at `TEF-CRI`, we need the start of the TEF legality window. Approach: add a `FORMAT_SET_STARTS` lookup mapping format start-codes to dates (e.g., `{ TEF: "2024-03-22", SV5: "2025-01-17", ... }`). Parse the first set from the meta-detected format, look up its date, use as `formatStart`. The lookup is a single object in `params.ts` — updated once when a new set enters rotation.
- **Matchup baseline transform** (`pass-normalize.ts`): reads `format_window` from source metadata — no change needed structurally, just receives the new format value.

## 3. Archetype Profiler Simplification

### Before: 3 passes

```
filter-weight → cluster (co-occurrence lift) → llm-label (Gemini)
```

Problems:
- Re-discovers archetypes that Limitless already labels
- Co-occurrence clustering is computationally expensive
- LLM step adds latency, cost, and fragility
- `minWeightedLists: 15` drops niche archetypes

### After: 2 passes

```
filter-weight → group-variant
```

### Pass 1: filter-weight (preserved)

- Same weighting logic (placement × recency)
- `formatStart` parameter derived from meta-detected format
- Output unchanged: `WeightedDecklistItem[]`

### Pass 2: group-variant (new, replaces cluster + llm-label)

Input: `WeightedDecklistItem[]`
Output: `ArchetypeProfile[]`

Logic:
1. Group by `variantName` (from decklist metadata), falling back to `archetype`
2. For each variant group:
   - Core cards: cards in ≥85% of weighted decks
   - Signature cards: core Pokemon whose card name contains any token from the variant label (e.g., "Dragapult Dusknoir" → Dragapult, Dusknoir)
   - Variable cards: cards in 10–85% of weighted decks
3. Filter groups below `minWeightedLists: 5` (lowered from 15 for fine-grained variants)
4. Derive `parentArchetype`: if variant name contains the coarse archetype name as a substring, use it; otherwise use the archetype field from the original decklist

### Parameters (`params.ts`)

- **Removed**: `liftThreshold`, `maxInclusion`, `minInclusion` (cluster-specific)
- **Preserved**: `coreThreshold`, `force`, `formatStart`, `halfLife`, `minWeightedLists`, `since`
- **New**: `minWeightedLists` default lowered to 5

### Files deleted

- `pass-cluster.ts` — co-occurrence clustering pass
- `pass-llm-label.ts` — Gemini LLM labeling pass
- `cluster.ts` — union-find cluster formation utility
- `lift.ts` — co-occurrence lift computation (extract `identifyCoreCards`/`identifyVariableCards` into shared util or inline in pass-group-variant)

## 4. Type Shape Changes

### ArchetypeProfile (before)

```typescript
{
  archetype: string
  clusters: LabeledCluster[]      // REMOVED
  coreCards: CoreCard[]
  signatureCards: string[]
  formatWindow: string
  lastUpdated: string
  totalWeightedLists: number
  variableCards: VariableCard[]
}
```

### ArchetypeProfile (after)

```typescript
{
  archetype: string                // the variant name (e.g., "Dragapult Dusknoir")
  variantName: string              // same as archetype for explicit naming
  parentArchetype: string          // coarse archetype (e.g., "Dragapult ex") for UI grouping
  coreCards: CoreCard[]
  signatureCards: string[]
  formatWindow: string
  lastUpdated: string
  totalWeightedLists: number
  variableCards: VariableCard[]
}
```

### Cascade path

| Layer | File | Change |
|-------|------|--------|
| Ingest types | `archetype-profiler/types.ts` | Remove `ArchetypeClusterResult`, `CardCluster`, `LabeledCluster`. Update `ArchetypeProfile`. |
| DB validation | `archetype-profiles-firestore.ts` | Remove `ClusterCardSchema`, `LabeledClusterSchema`. Add `variantName`, `parentArchetype`. |
| Logic types | `deck-audit/types.ts` | Mirror ingest types. Remove `LabeledCluster`, `ClusterCard`, `LabeledCluster`. |
| Logic barrel | `deck-audit/index.ts` | Remove cluster type re-exports. |

## 5. Logic Layer Updates

### matchArchetype() (`matcher.ts`)

- Same signature card matching algorithm
- **New tiebreaker**: when multiple profiles match (all signature cards present), prefer the one with the highest weighted core card overlap
- Weighted overlap = sum of `coreCard.weightedInclusion` for each core card also in the decklist
- Secondary tiebreaker: `totalWeightedLists` (prefer more popular variants)

### auditDeck() (`auditor.ts`)

- **Removed**: cluster analysis loop (`for (const cluster of profile.clusters)`), cluster status reporting (missing/partial/complete)
- **Preserved**: missing core cards detection, unusual cards detection (cards not in coreCards ∪ variableCards), basic energy filtering
- **New**: simplified audit result — `missingCore`, `unusualCards`, `orphans`

### detectOrphans() (`orphans.ts`)

- Rewrite to compare decklist Pokemon against `coreCards` instead of iterating `clusters`
- Any Pokemon in the deck not present in the profile's core card list (with ≥70% weighted inclusion) is flagged as an orphan

### detectOpponentArchetype() (`detect-archetype.ts`)

- Lower `CONFIDENCE_THRESHOLD` from 0.5 → 0.3
- Variant profiles have fewer signature cards each, so confidence scores will be lower
- Core card tiebreaker unchanged, just applied more often due to lower match threshold

### buildMatchupDossier() (`matchup-dossier.ts`)

- `findBaseline()` matches by normalized archetype name
- With variant-remit profiles, baselines use the same variant names
- No structural change needed — just updated data granularity

## 6. DB Layer

`ArchetypeProfileDocSchema` (`archetype-profiles-firestore.ts`):
- Remove `ClusterCardSchema`, `LabeledClusterSchema`
- Add `variantName: Schema.String`, `parentArchetype: Schema.String`
- Existing `onExcessProperty: "ignore"` on decode means old docs with `clusters` won't throw — they just won't be used

## 7. UI Updates

### Workshop deck detail (`toolbelt.workshop.$deckId._index.tsx`)

- Replace plain `<select>` with searchable combobox for archetype selection
- Borrow `KataSelect` pattern from existing codebase (type-to-filter, dropdown)
- Group options under `parentArchetype` headers in the dropdown
- Opponent archetype dropdowns use the same component

### Deck audit radar (`toolbelt.deck-audit.tsx`)

- Remove cluster overlay rendering (the cluster sections in the radar)
- Coaching text updated to reference variant name using `profile.variantName`
- Radar axis computation unchanged (uses `coreCards` from `computeOverlay`)

### Loader

- `loader()` fetches profiles in parallel with baselines via `Effect.all`
- No structural change needed — payload is ~250KB for 45 profiles
- `ArchetypeProfileQueries.listAll()` returns the updated type naturally

## 8. Cloud Scheduler for Archetype Profiler

The pipeline has `schedule: "0 6 * * 0"` (Sundays 6am UTC) but no Cloud Scheduler job exists to trigger it.

Add to `infra/ingest.ts`:

```typescript
new gcp.cloudscheduler.Job("archetype-profiler-weekly", {
  description: "Weekly archetype profile computation — groups decklists by variant, writes to Firestore archetype_profiles",
  httpTarget: {
    uri: pulumi.interpolate`${ingestUrl}/dispatcher`,
    httpMethod: "POST",
    headers: { "Content-Type": "application/json" },
    body: Buffer.from(JSON.stringify({
      pipeline: "archetype-profiler",
      params: { force: true },
    })).toString("base64"),
    oidcToken: { serviceAccountEmail: ingestSa.email },
  },
  schedule: "0 6 * * 0",
  timeZone: "UTC",
})
```

## 9. Files Summary

### Create

| File | Purpose |
|------|---------|
| `apps/ingest/src/transform/archetype-profiler/pass-group-variant.ts` | New Pass 2: variant-level aggregation |
| `apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts` | Unit tests |

### Delete

| File | Why |
|------|-----|
| `apps/ingest/src/transform/archetype-profiler/pass-cluster.ts` | Replaced by pass-group-variant |
| `apps/ingest/src/transform/archetype-profiler/pass-llm-label.ts` | LLM labeling unnecessary |
| `apps/ingest/src/transform/archetype-profiler/cluster.ts` | Only used by pass-cluster |
| `apps/ingest/src/transform/archetype-profiler/lift.ts` | Extract core/variable identification into pass-group-variant, delete rest |

### Edit

| File | Change |
|------|--------|
| `apps/ingest/src/limitless/meta-scraper.ts` | URL + format auto-detection |
| `apps/ingest/src/limitless/meta-scraper.test.ts` | Update HTML fixtures |
| `apps/ingest/src/sources/limitless-meta-source.ts` | Remove FORMAT constant |
| `apps/ingest/src/sources/limitless-meta-source.test.ts` | Update assertions |
| `apps/ingest/src/sources/limitless-matchup-source.ts` | Remove FORMAT_WINDOW |
| `apps/ingest/src/sources/limitless-matchup-source.test.ts` | Update assertions |
| `apps/ingest/src/transform/archetype-profiler/pipeline.ts` | Update pass array, imports |
| `apps/ingest/src/transform/archetype-profiler/params.ts` | Remove cluster params, lower thresholds |
| `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts` | Update formatStart derivation |
| `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.test.ts` | Update test params |
| `apps/ingest/src/transform/archetype-profiler/types.ts` | Simplify type hierarchy |
| `apps/ingest/src/transform/archetype-profiler/sink.ts` | Assertion update |
| `apps/ingest/src/transform/matchup-baseline/pass-normalize.test.ts` | Update format_window fixtures |
| `packages/db/src/queries/archetype-profiles-firestore.ts` | Update schema |
| `packages/logic/src/deck-audit/types.ts` | Mirror new profile shape |
| `packages/logic/src/deck-audit/index.ts` | Update exports |
| `packages/logic/src/deck-audit/matcher.ts` | Add weighted overlap tiebreaker |
| `packages/logic/src/deck-audit/matcher.test.ts` | Update fixtures, add tiebreaker tests |
| `packages/logic/src/deck-audit/auditor.ts` | Drop cluster analysis, add parentArchetype field |
| `packages/logic/src/deck-audit/auditor.test.ts` | Update fixtures, remove cluster assertions |
| `packages/logic/src/deck-audit/orphans.ts` | Rewrite to use coreCards |
| `packages/logic/src/game-log/detect-archetype.ts` | Lower CONFIDENCE_THRESHOLD |
| `packages/logic/src/game-log/detect-archetype.test.ts` | Update thresholds |
| `packages/logic/src/workshop/matchup-dossier.test.ts` | Update formatWindow fixtures |
| `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` | Searchable combobox |
| `apps/web/app/routes/toolbelt.deck-audit.tsx` | Remove cluster overlay, use variantName |
| `infra/ingest.ts` | Add Cloud Scheduler job for profiler |
| `docs/specs/archetype-profiler.md` | Update spec doc |
| `CONTEXT.md` | Update archetype definition |

## 10. Migration Path

1. Deploy meta scraper change first — populates BQ with variant-rich `meta_snapshot` data
2. Deploy new profiler + update Firestore collection — overwrites `archetype_profiles` with simplified shape
3. Deploy logic + DB package updates — consumers handle new shape, old `clusters` field ignored via `onExcessProperty`
4. Deploy UI updates — combobox, radar, coaching text
5. Delete old profiler code files

No backward compatibility issues:
- DB decode uses `onExcessProperty: "ignore"` — old docs with `clusters` silently ignored
- All consumers read `coreCards`, `signatureCards`, `variableCards` which persist unchanged
- Cloud Scheduler job is additive — no existing job to migrate
