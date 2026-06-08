# Archetype Profiler — Implementation Plan (Phase 1-2)

## Spec Reference
`docs/specs/archetype-profiler.md`

## Phase 1: Types & Schemas

---

### Task 1: Defining archetype profile types

**File:** `apps/ingest/src/transform/archetype-profiler/types.ts` (NEW)

All types from the spec — used by passes, sink, and the logic layer.

#### Complete File:

```typescript
/**
 * Archetype Profiler types — shared across all passes and the deck-audit logic.
 */

// ---------------------------------------------------------------------------
// Pipeline intermediate types
// ---------------------------------------------------------------------------

/** A decklist item enriched with its computed weight (output of Pass 1) */
export interface WeightedDecklistItem {
  readonly archetype: string;
  readonly cards: readonly DeckCard[];
  readonly placement: number;
  readonly player: string;
  readonly sourceItemId: string;
  readonly tournamentDate: string;
  readonly tournamentName: string;
  readonly weight: number;
}

export interface DeckCard {
  readonly category: "energy" | "pokemon" | "trainer";
  readonly count: number;
  readonly name: string;
  readonly number: string;
  readonly set: string;
}

// ---------------------------------------------------------------------------
// Pass 2 output: Cluster results per archetype
// ---------------------------------------------------------------------------

export interface ArchetypeClusterResult {
  readonly archetype: string;
  readonly clusters: CardCluster[];
  readonly coreCards: CoreCard[];
  readonly signatureCards: readonly string[];
  readonly totalWeightedLists: number;
}

export interface CardCluster {
  readonly avgInclusion: number;
  readonly cards: ClusterCard[];
  readonly id: string;
}

export interface ClusterCard {
  readonly avgCopies: number;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly name: string;
  readonly weightedInclusion: number;
}

export interface CoreCard {
  readonly avgCopies: number;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly name: string;
  readonly weightedInclusion: number;
}

// ---------------------------------------------------------------------------
// Pass 3 output: Labeled profiles (final pipeline output)
// ---------------------------------------------------------------------------

export interface ArchetypeProfile {
  readonly archetype: string;
  readonly clusters: LabeledCluster[];
  readonly coreCards: CoreCard[];
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly signatureCards: readonly string[];
  readonly totalWeightedLists: number;
}

export interface LabeledCluster {
  readonly avgInclusion: number;
  readonly cards: ClusterCard[];
  readonly id: string;
  readonly role: string | null;
}

// ---------------------------------------------------------------------------
// Deck Audit types (consumed by packages/logic)
// ---------------------------------------------------------------------------

export interface ArchetypeMatch {
  readonly archetype: string;
  readonly confidence: "exact" | "partial";
  readonly profile: ArchetypeProfile;
}

export interface DeckAudit {
  readonly archetype: string;
  readonly clusterAnalysis: ClusterAuditItem[];
  readonly coreMissing: CoreMissingItem[];
  readonly unusualCards: UnusualCardItem[];
}

export interface ClusterAuditItem {
  readonly cluster: LabeledCluster;
  readonly missingCards: readonly { name: string; recommendedCopies: number }[];
  readonly present: boolean;
  readonly status: "complete" | "missing" | "partial";
}

export interface CoreMissingItem {
  readonly expectedCopies: number;
  readonly name: string;
  readonly reason: string;
}

export interface UnusualCardItem {
  readonly name: string;
  readonly note: string;
}
```

#### Test: (type-only file — verified by typecheck)

```bash
pnpm --filter @pokedojo/ingest exec tsc --noEmit --strict apps/ingest/src/transform/archetype-profiler/types.ts
```

#### Commit:

```bash
git commit -m "feat(archetype-profiler): add type definitions for profile pipeline"
```

---

### Task 2: Defining pipeline params schema

**File:** `apps/ingest/src/transform/archetype-profiler/params.ts` (NEW)

Effect Schema for pipeline params — provides runtime validation and static types.

#### Complete File:

```typescript
/**
 * Archetype Profiler pipeline params — validated at pipeline entry.
 */
import * as S from "effect/Schema";

export const ArchetypeProfilerParamsSchema = S.Struct({
  coreThreshold: S.optional(S.Number).pipe(S.withDefault(() => 0.9)),
  force: S.optional(S.Boolean).pipe(S.withDefault(() => false)),
  formatStart: S.optional(S.String).pipe(S.withDefault(() => "2025-09-01")),
  halfLife: S.optional(S.Number).pipe(S.withDefault(() => 60)),
  liftThreshold: S.optional(S.Number).pipe(S.withDefault(() => 2.0)),
  minWeightedLists: S.optional(S.Number).pipe(S.withDefault(() => 20)),
  since: S.optional(S.String),
});

export type ArchetypeProfilerParams = S.Schema.Type<typeof ArchetypeProfilerParamsSchema>;
```

#### Test: (schema validated in pass-filter-weight tests)

```bash
pnpm --filter @pokedojo/ingest exec tsc --noEmit
```

#### Commit:

```bash
git commit -m "feat(archetype-profiler): add params schema with defaults"
```

---

## Phase 2: Filter & Weight Pass

---

### Task 3: Implementing weighting functions

**File:** `apps/ingest/src/transform/archetype-profiler/weighting.ts` (NEW)

Pure functions for placement and recency weighting. Unit-testable in isolation.

#### Complete File:

```typescript
/**
 * Weighting functions for archetype profiler.
 *
 * Placement: 1/log2(p+1) — rewards top finishes (1st=1.0, 8th=0.315)
 * Recency: 2^(-days/halfLife) — exponential decay toward 0 over time
 */

/**
 * Compute placement-based weight.
 * Higher placements → higher weight. 1st place = 1.0.
 *
 * Formula: 1 / log2(placement + 1)
 */
export function placementWeight(placement: number): number {
  if (placement < 1) return 0;
  return 1 / Math.log2(placement + 1);
}

/**
 * Compute recency-based weight.
 * More recent tournaments → higher weight. Today = 1.0.
 *
 * Formula: 2^(-daysSince / halfLife)
 */
export function recencyWeight(daysSinceTournament: number, halfLife: number): number {
  if (daysSinceTournament < 0) return 1;
  if (halfLife <= 0) return 0;
  return Math.pow(2, -daysSinceTournament / halfLife);
}

/**
 * Compute combined weight for a decklist.
 */
export function combinedWeight(placement: number, daysSinceTournament: number, halfLife: number): number {
  return placementWeight(placement) * recencyWeight(daysSinceTournament, halfLife);
}

/**
 * Compute days between two dates (ISO strings or Date objects).
 */
export function daysBetween(from: Date | string, to: Date | string): number {
  const fromMs = typeof from === "string" ? new Date(from).getTime() : from.getTime();
  const toMs = typeof to === "string" ? new Date(to).getTime() : to.getTime();
  return Math.max(0, (toMs - fromMs) / (1000 * 60 * 60 * 24));
}
```

**Test File:** `apps/ingest/src/transform/archetype-profiler/weighting.test.ts` (NEW)

```typescript
import { describe, expect, it } from "vitest";

import { combinedWeight, daysBetween, placementWeight, recencyWeight } from "./weighting.js";

describe("placementWeight", () => {
  it("returns 1.0 for 1st place", () => {
    expect(placementWeight(1)).toBeCloseTo(1.0);
  });

  it("returns ~0.431 for 4th place", () => {
    expect(placementWeight(4)).toBeCloseTo(0.431, 2);
  });

  it("returns ~0.315 for 8th place", () => {
    expect(placementWeight(8)).toBeCloseTo(0.315, 2);
  });

  it("returns ~0.125 for 256th place", () => {
    expect(placementWeight(256)).toBeCloseTo(0.125, 2);
  });

  it("returns 0 for placement < 1", () => {
    expect(placementWeight(0)).toBe(0);
    expect(placementWeight(-1)).toBe(0);
  });
});

describe("recencyWeight", () => {
  it("returns 1.0 for today (0 days)", () => {
    expect(recencyWeight(0, 60)).toBeCloseTo(1.0);
  });

  it("returns 0.5 at exactly one half-life (60 days)", () => {
    expect(recencyWeight(60, 60)).toBeCloseTo(0.5);
  });

  it("returns ~0.707 at 30 days with halfLife=60", () => {
    expect(recencyWeight(30, 60)).toBeCloseTo(0.707, 2);
  });

  it("returns ~0.25 at 120 days with halfLife=60", () => {
    expect(recencyWeight(120, 60)).toBeCloseTo(0.25, 2);
  });

  it("returns 1 for negative days (future tournaments)", () => {
    expect(recencyWeight(-10, 60)).toBe(1);
  });

  it("returns 0 for zero halfLife", () => {
    expect(recencyWeight(30, 0)).toBe(0);
  });
});

describe("combinedWeight", () => {
  it("combines placement and recency multiplicatively", () => {
    // 1st place (1.0) × today (1.0) = 1.0
    expect(combinedWeight(1, 0, 60)).toBeCloseTo(1.0);
  });

  it("4th place 60 days ago = 0.431 × 0.5 = 0.216", () => {
    expect(combinedWeight(4, 60, 60)).toBeCloseTo(0.216, 2);
  });
});

describe("daysBetween", () => {
  it("computes days between two ISO dates", () => {
    expect(daysBetween("2025-06-01", "2025-06-04")).toBeCloseTo(3);
  });

  it("returns 0 for same date", () => {
    expect(daysBetween("2025-06-01", "2025-06-01")).toBe(0);
  });

  it("returns 0 for reversed dates (no negative)", () => {
    expect(daysBetween("2025-06-04", "2025-06-01")).toBe(0);
  });
});
```

#### Verification:

```bash
pnpm --filter @pokedojo/ingest test -- --grep "weighting"
```

#### Commit:

```bash
git commit -m "feat(archetype-profiler): add weighting functions with tests"
```

---

### Task 4: Implementing the filter-and-weight pass

**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts` (NEW)

The first pass: reads raw BQ items, parses metadata, computes weights, groups by archetype, discards archetypes below minimum threshold.

#### Complete File:

```typescript
/**
 * Pass 1: Filter & Weight
 *
 * Reads raw deck_list items from BQ, parses metadata, computes combined
 * placement×recency weight, and outputs WeightedDecklistItem[].
 *
 * Drops archetypes with fewer than `minWeightedLists` total weight.
 */
import { Effect, Schema } from "effect";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { Pass, PassContext } from "../types.js";
import type { DeckCard, WeightedDecklistItem } from "./types.js";

import { PassExecutionError } from "../errors.js";
import { combinedWeight, daysBetween } from "./weighting.js";

// ---------------------------------------------------------------------------
// Metadata shape (from Limitless decklist items)
// ---------------------------------------------------------------------------

const DeckCardSchema = Schema.Struct({
  category: Schema.Literal("energy", "pokemon", "trainer"),
  count: Schema.Number,
  name: Schema.String,
  number: Schema.String,
  set: Schema.String,
});

const DecklistMetadataSchema = Schema.Struct({
  archetype: Schema.String,
  cards: Schema.Array(DeckCardSchema),
  country: Schema.optional(Schema.String),
  placement: Schema.Number,
  player: Schema.optional(Schema.String).pipe(Schema.withDefault(() => "Unknown")),
  tournament_date: Schema.String,
  tournament_name: Schema.optional(Schema.String).pipe(Schema.withDefault(() => "Unknown")),
});

// ---------------------------------------------------------------------------
// Output schema (for BQ intermediate persistence)
// ---------------------------------------------------------------------------

const WeightedDecklistItemSchema = Schema.Struct({
  archetype: Schema.String,
  cards: Schema.Array(DeckCardSchema),
  placement: Schema.Number,
  player: Schema.String,
  sourceItemId: Schema.String,
  tournamentDate: Schema.String,
  tournamentName: Schema.String,
  weight: Schema.Number,
});

// ---------------------------------------------------------------------------
// Pass definition
// ---------------------------------------------------------------------------

export const filterWeightPass: Pass<RawItemRow, WeightedDecklistItem> = {
  execute: (input: readonly RawItemRow[], ctx: PassContext) =>
    Effect.gen(function* () {
      const params = ctx.params;
      const halfLife = typeof params.halfLife === "number" ? params.halfLife : 60;
      const minWeightedLists = typeof params.minWeightedLists === "number" ? params.minWeightedLists : 20;
      const formatStart = typeof params.formatStart === "string" ? params.formatStart : "2025-09-01";
      const now = new Date().toISOString();

      const weighted: WeightedDecklistItem[] = [];
      let skipped = 0;

      for (const item of input) {
        // Parse metadata
        const raw = typeof item.metadata === "string" ? JSON.parse(item.metadata) : item.metadata;
        const decoded = Schema.decodeUnknownOption(DecklistMetadataSchema)(raw);

        if (decoded._tag === "None") {
          skipped += 1;
          continue;
        }

        const meta = decoded.value;

        // Filter by format boundary
        if (meta.tournament_date < formatStart) {
          skipped += 1;
          continue;
        }

        // Compute weight
        const days = daysBetween(meta.tournament_date, now);
        const weight = combinedWeight(meta.placement, days, halfLife);

        weighted.push({
          archetype: meta.archetype,
          cards: meta.cards as readonly DeckCard[],
          placement: meta.placement,
          player: meta.player,
          sourceItemId: item.source_item_id,
          tournamentDate: meta.tournament_date,
          tournamentName: meta.tournament_name,
          weight,
        });
      }

      yield* Effect.logInfo(
        `Filter-weight: ${weighted.length} items weighted, ${skipped} skipped`,
      );

      // Group by archetype and discard underpopulated ones
      const byArchetype = new Map<string, WeightedDecklistItem[]>();
      for (const item of weighted) {
        const existing = byArchetype.get(item.archetype) ?? [];
        existing.push(item);
        byArchetype.set(item.archetype, existing);
      }

      const qualified: WeightedDecklistItem[] = [];
      for (const [archetype, items] of byArchetype) {
        const totalWeight = items.reduce((sum, i) => sum + i.weight, 0);
        if (totalWeight >= minWeightedLists) {
          qualified.push(...items);
        } else {
          yield* Effect.logDebug(
            `Dropping archetype "${archetype}": totalWeight=${totalWeight.toFixed(1)} < ${minWeightedLists}`,
          );
        }
      }

      yield* Effect.logInfo(
        `Filter-weight complete: ${qualified.length} items in ${byArchetype.size} archetypes (${byArchetype.size - [...byArchetype.keys()].filter((a) => qualified.some((q) => q.archetype === a)).length} dropped)`,
      );

      return qualified;
    }).pipe(
      Effect.mapError((cause) =>
        new PassExecutionError({
          cause,
          message: `Filter-weight pass failed: ${String(cause)}`,
          pass: "filter-weight",
        }),
      ),
    ),
  name: "filter-weight",
  outputSchema: WeightedDecklistItemSchema,
  outputTable: "archetype_profiler_weighted",
};
```

**Test File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.test.ts` (NEW)

```typescript
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { PassContext } from "../types.js";
import type { WeightedDecklistItem } from "./types.js";

import { filterWeightPass } from "./pass-filter-weight.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeItem(overrides: {
  archetype?: string;
  cards?: { category: string; count: number; name: string; number: string; set: string }[];
  placement?: number;
  tournament_date?: string;
}): RawItemRow {
  const metadata = {
    archetype: overrides.archetype ?? "Dragapult Dusknoir",
    cards: overrides.cards ?? [
      { category: "pokemon", count: 4, name: "Dragapult ex", number: "130", set: "SV6" },
    ],
    placement: overrides.placement ?? 1,
    player: "Test Player",
    tournament_date: overrides.tournament_date ?? "2025-06-01",
    tournament_name: "Test Regional",
  };

  return {
    category: "tournament-results",
    content_hash: "abc123",
    content_type: "deck_list",
    ingested_at: "2025-06-06T00:00:00Z",
    metadata,
    published_at: "2025-06-01T00:00:00Z",
    row_id: "test-row-1",
    run_id: "test-run",
    source: "limitless",
    source_item_id: `limitless-${Math.random()}`,
    tags: [],
    title: "Test Decklist",
  };
}

const mockCtx: PassContext = {
  llm: {} as PassContext["llm"],
  params: {
    formatStart: "2025-01-01",
    halfLife: 60,
    minWeightedLists: 2,
  },
  passOutputs: {},
  runId: "test-run-1",
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("filterWeightPass", () => {
  it("computes weight for valid items", async () => {
    const items = [makeItem({ placement: 1 }), makeItem({ placement: 8 })];

    const result = await Effect.runPromise(
      filterWeightPass.execute(items, mockCtx),
    );

    expect(result).toHaveLength(2);
    expect(result[0].weight).toBeGreaterThan(0);
    expect(result[0].weight).toBeGreaterThan(result[1].weight);
  });

  it("filters items before formatStart", async () => {
    const items = [
      makeItem({ tournament_date: "2024-08-01" }), // before formatStart
      makeItem({ tournament_date: "2025-03-01" }), // after formatStart
    ];

    const result = await Effect.runPromise(
      filterWeightPass.execute(items, mockCtx),
    );

    expect(result).toHaveLength(1);
    expect(result[0].tournamentDate).toBe("2025-03-01");
  });

  it("drops archetypes below minWeightedLists", async () => {
    const ctx: PassContext = {
      ...mockCtx,
      params: { ...mockCtx.params, minWeightedLists: 100 },
    };

    const items = [makeItem({}), makeItem({})];

    const result = await Effect.runPromise(
      filterWeightPass.execute(items, ctx),
    );

    expect(result).toHaveLength(0);
  });

  it("skips items with invalid metadata", async () => {
    const badItem: RawItemRow = {
      category: "tournament-results",
      content_hash: "bad",
      content_type: "deck_list",
      ingested_at: "2025-06-06T00:00:00Z",
      metadata: { invalid: true },
      published_at: "2025-06-01T00:00:00Z",
      row_id: "bad-row",
      run_id: "test-run",
      source: "limitless",
      source_item_id: "bad-item",
      tags: [],
      title: "Bad Item",
    };

    const result = await Effect.runPromise(
      filterWeightPass.execute([badItem, makeItem({})], mockCtx),
    );

    // Good item passes, bad one skipped
    expect(result).toHaveLength(1);
  });

  it("preserves archetype and card data in output", async () => {
    const items = [makeItem({ archetype: "Lugia Archeops" })];

    const result = await Effect.runPromise(
      filterWeightPass.execute(items, mockCtx),
    );

    expect(result[0].archetype).toBe("Lugia Archeops");
    expect(result[0].cards).toHaveLength(1);
    expect(result[0].cards[0].name).toBe("Dragapult ex");
  });
});
```

#### Verification:

```bash
pnpm --filter @pokedojo/ingest test -- --grep "filterWeightPass"
```

#### Commit:

```bash
git commit -m "feat(archetype-profiler): implement filter-and-weight pass with tests"
```

---

## Phase 2 Complete — Next Steps

After Phase 1-2 is implemented and verified:
- Phase 3 (Tasks 5-7): Cluster pass — co-occurrence lift + connected components
- Phase 4 (Task 8): LLM labeling pass
- Phase 5 (Tasks 9-11): Sink, pipeline assembly, registry
- Phase 6-8 (Tasks 12-17): Logic layer + web route

Each subsequent phase will get its own Pass 2 specification after the prior phase lands.
