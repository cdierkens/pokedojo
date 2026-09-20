# Online Decklist Ingestion + Archetype Profiler Fix — Implementation Plan

This is a Pass 2 surgical edit plan. Apply each `old_str` and `new_str` exactly. For new files, create the file with the complete contents shown.

Firestore set-date lookup used for Task 1 found these live codes and release dates: `WHT`/`BLK` 2025-07-17, `MEG` 2025-09-26, `PFL` 2025-11-14, `ASC` 2026-01-30, `POR` 2026-03-27, `CRI` 2026-05-22, `PBL` 2026-07-17, `30C` 2026-09-16. No Firestore set docs for live code `MEE` or the prompt's `me02` → `POR` mapping were present; Firestore has `me02` as `PFL` and `me03` as `POR`.

## ✅ Task 1: Extending format-start table and renaming the floor param
**Files:** `apps/ingest/src/transform/archetype-profiler/params.ts`, `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.test.ts`, `apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts`

### Edit 1.1: Add the params RED test
**File:** `apps/ingest/src/transform/archetype-profiler/params.test.ts`
new file contents:
```ts
import * as S from "effect/Schema";
import { describe, expect, it } from "vitest";

import { ArchetypeProfilerParamsSchema, deriveFormatStart } from "./params.js";

describe("ArchetypeProfilerParamsSchema", () => {
  it("defaults to the distinct-list floor", () => {
    const decoded = S.decodeUnknownSync(ArchetypeProfilerParamsSchema)({});

    expect(decoded.minDistinctLists).toBe(10);
    expect("minWeightedLists" in decoded).toBe(false);
  });

  it("derives format starts from 2026 live codes", () => {
    expect(deriveFormatStart("ASC-POR-CRI")).toBe("2026-01-30");
    expect(deriveFormatStart("POR-CRI-PBL")).toBe("2026-03-27");
    expect(deriveFormatStart("CRI-PBL-30C")).toBe("2026-05-22");
    expect(deriveFormatStart("PBL-30C")).toBe("2026-07-17");
    expect(deriveFormatStart("30C" )).toBe("2026-09-16");
  });
});
```

### RED
```bash
pnpm --filter @pokedojo/ingest test -- params
# Expected: FAIL because params.test.ts is new and minDistinctLists plus 2026 set dates are not implemented.
```

### Edit 1.2: Extend set starts and rename the schema/default field
**File:** `apps/ingest/src/transform/archetype-profiler/params.ts`
old_str:
```ts
export const FORMAT_SET_STARTS: Record<string, string> = {
  CRI: "2025-06-20",
  JTG: "2025-09-12",
  PRE: "2025-01-17",
  RIV: "2025-12-05",
  SCR: "2024-09-13",
  SFA: "2024-08-02",
  SSP: "2024-11-08",
  SV5: "2025-03-28",
  TEF: "2024-03-22",
  TWM: "2024-06-21",
};
```
new_str:
```ts
export const FORMAT_SET_STARTS: Record<string, string> = {
  "30C": "2026-09-16",
  ASC: "2026-01-30",
  BLK: "2025-07-17",
  CRI: "2026-05-22",
  JTG: "2025-09-12",
  MEG: "2025-09-26",
  PBL: "2026-07-17",
  PFL: "2025-11-14",
  POR: "2026-03-27",
  PRE: "2025-01-17",
  RIV: "2025-12-05",
  SCR: "2024-09-13",
  SFA: "2024-08-02",
  SSP: "2024-11-08",
  SV5: "2025-03-28",
  TEF: "2024-03-22",
  TWM: "2024-06-21",
  WHT: "2025-07-17",
};
```

### Edit 1.3: Rename the params floor
**File:** `apps/ingest/src/transform/archetype-profiler/params.ts`
old_str:
```ts
  halfLife: S.optionalWith(S.Number, { default: () => 60 }),
  minWeightedLists: S.optionalWith(S.Number, { default: () => 5 }),
  since: S.optional(S.String),
});
```
new_str:
```ts
  halfLife: S.optionalWith(S.Number, { default: () => 60 }),
  minDistinctLists: S.optionalWith(S.Number, { default: () => 10 }),
  since: S.optional(S.String),
});
```

### Edit 1.4: Rename the default floor
**File:** `apps/ingest/src/transform/archetype-profiler/params.ts`
old_str:
```ts
  formatStart: "2025-09-01",
  halfLife: 60,
  minWeightedLists: 5,
} as const;
```
new_str:
```ts
  formatStart: "2025-09-01",
  halfLife: 60,
  minDistinctLists: 10,
} as const;
```

### Edit 1.5: Update existing pass test params
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.test.ts`
old_str:
```ts
    halfLife: 60,
    minWeightedLists: 0.1,
```
new_str:
```ts
    halfLife: 60,
    minDistinctLists: 1,
```

### Edit 1.6: Rename filter-weight test title and param
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.test.ts`
old_str:
```ts
  it("drops archetypes below minWeightedLists", async () => {
    const ctx: PassContext = {
      ...mockCtx,
      params: { ...mockCtx.params, minWeightedLists: 100 },
    };
```
new_str:
```ts
  it("drops archetypes below minDistinctLists", async () => {
    const ctx: PassContext = {
      ...mockCtx,
      params: { ...mockCtx.params, minDistinctLists: 100 },
    };
```

### Edit 1.7: Update group-variant tests to the new param
**File:** `apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts`
old_str:
```ts
      groupVariantPass.execute(items, { ...mockCtx, params: { minWeightedLists: 1 } }),
```
new_str:
```ts
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 1 } }),
```

### Edit 1.8: Update the remaining group-variant param references
**File:** `apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts`
old_str:
```ts
  it("drops archetypes below minWeightedLists", async () => {
    const items = [makeItem()];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minWeightedLists: 5 } }),
    );
```
new_str:
```ts
  it("drops archetypes below minDistinctLists", async () => {
    const items = [makeItem()];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 5 } }),
    );
```

### Edit 1.9: Replace the four remaining `minWeightedLists: 1` instances
**File:** `apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts`
old_str:
```ts
params: { minWeightedLists: 1 }
```
new_str:
```ts
params: { minDistinctLists: 1 }
```

### GREEN
```bash
pnpm --filter @pokedojo/ingest test -- params pass-filter-weight pass-group-variant
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/transform/archetype-profiler/params.ts apps/ingest/src/transform/archetype-profiler/params.test.ts apps/ingest/src/transform/archetype-profiler/pass-filter-weight.test.ts apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts && git commit -m "feat(archetype-profiler): use distinct list floor" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 2: Adding sampleSize/tierBreakdown and provenance to profile types
**Files:** `apps/ingest/src/transform/archetype-profiler/types.ts`, `packages/types/src/archetype-profile.ts`, `packages/types/src/index.ts`, `packages/db/src/queries/archetype-profiles.ts`, `packages/db/src/queries/archetype-profiles-firestore.ts`, `packages/db/src/queries/archetype-profiles-firestore.test.ts`, `packages/logic/src/deck-audit/types.ts`

### Edit 2.1: Add shared type schema test
**File:** `packages/types/src/archetype-profile.test.ts`
new file contents:
```ts
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { ArchetypeProfileSchema } from "./archetype-profile.js";

const baseProfile = {
  archetype: "Charizard ex",
  coreCards: [{ avgCopies: 3, category: "pokemon", name: "Charizard ex", weightedInclusion: 0.9 }],
  formatWindow: "2026-standard",
  lastUpdated: "2026-08-01T00:00:00Z",
  parentArchetype: "Charizard",
  signatureCards: ["Charizard ex"],
  totalWeightedLists: 100,
  variableCards: [{ avgCopies: 1, inclusion: 0.5, name: "Boss's Orders" }],
  variantName: "Charizard ex",
};

describe("ArchetypeProfileSchema", () => {
  it("decodes old profiles without sample fields", () => {
    const decoded = Schema.decodeUnknownSync(ArchetypeProfileSchema)(baseProfile);

    expect(decoded.sampleSize).toBeUndefined();
    expect(decoded.tierBreakdown).toBeUndefined();
  });

  it("decodes profile sample fields", () => {
    const decoded = Schema.decodeUnknownSync(ArchetypeProfileSchema)({
      ...baseProfile,
      sampleSize: 31,
      tierBreakdown: { official: 10, online: 21 },
    });

    expect(decoded.sampleSize).toBe(31);
    expect(decoded.tierBreakdown).toEqual({ official: 10, online: 21 });
  });
});
```

### RED
```bash
pnpm --filter @pokedojo/types test -- archetype-profile
# Expected: FAIL because the shared archetype profile schema does not exist.
```

### Edit 2.2: Create shared profile schema
**File:** `packages/types/src/archetype-profile.ts`
new file contents:
```ts
import { Schema } from "effect";

export const CoreCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  category: Schema.Literal("energy", "pokemon", "trainer"),
  name: Schema.String,
  weightedInclusion: Schema.Number,
});

export const VariableCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  inclusion: Schema.Number,
  name: Schema.String,
});

export const ArchetypeProfileSchema = Schema.Struct({
  archetype: Schema.String,
  coreCards: Schema.Array(CoreCardSchema),
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  parentArchetype: Schema.optionalWith(Schema.String, { default: () => "" }),
  sampleSize: Schema.optional(Schema.Number),
  signatureCards: Schema.Array(Schema.String),
  tierBreakdown: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Number })),
  totalWeightedLists: Schema.Number,
  variableCards: Schema.Array(VariableCardSchema),
  variantName: Schema.optionalWith(Schema.String, { default: () => "" }),
});

export type ArchetypeProfile = Schema.Schema.Type<typeof ArchetypeProfileSchema>;
export type CoreCard = Schema.Schema.Type<typeof CoreCardSchema>;
export type VariableCard = Schema.Schema.Type<typeof VariableCardSchema>;
```

### Edit 2.3: Export the shared profile schema
**File:** `packages/types/src/index.ts`
old_str:
```ts
export { CardFaceSchema } from "./card-face.js";
export type { CardFace } from "./card-face.js";
```
new_str:
```ts
export { ArchetypeProfileSchema, CoreCardSchema, VariableCardSchema } from "./archetype-profile.js";
export type { ArchetypeProfile, CoreCard, VariableCard } from "./archetype-profile.js";

export { CardFaceSchema } from "./card-face.js";
export type { CardFace } from "./card-face.js";
```

### Edit 2.4: Add sample fields to ingest profile type
**File:** `apps/ingest/src/transform/archetype-profiler/types.ts`
old_str:
```ts
  readonly parentArchetype: string;
  readonly signatureCards: readonly string[];
  readonly totalWeightedLists: number;
```
new_str:
```ts
  readonly parentArchetype: string;
  readonly sampleSize?: number;
  readonly signatureCards: readonly string[];
  readonly tierBreakdown?: Readonly<Record<string, number>>;
  readonly totalWeightedLists: number;
```

### Edit 2.5: Add provenance to weighted item type
**File:** `apps/ingest/src/transform/archetype-profiler/types.ts`
old_str:
```ts
  readonly cards: readonly { category: "energy" | "pokemon" | "trainer"; count: number; name: string; number: string; set: string }[];
  readonly placement: number;
  readonly player: string;
  readonly sourceItemId: string;
```
new_str:
```ts
  readonly cards: readonly { category: "energy" | "pokemon" | "trainer"; count: number; name: string; number: string; set: string }[];
  readonly eventTier?: string;
  readonly placement: number;
  readonly platform?: string;
  readonly player: string;
  readonly sourceItemId: string;
```

### Edit 2.6: Add tournament provenance to weighted item type
**File:** `apps/ingest/src/transform/archetype-profiler/types.ts`
old_str:
```ts
  readonly tournamentDate: string;
  readonly tournamentName: string;
  readonly variantName: string;
```
new_str:
```ts
  readonly tournamentDate: string;
  readonly tournamentId?: string;
  readonly tournamentName: string;
  readonly tournamentUrl?: string;
  readonly variantName: string;
```

### Edit 2.7: Add sample fields to db query interface
**File:** `packages/db/src/queries/archetype-profiles.ts`
old_str:
```ts
  readonly parentArchetype: string;
  readonly signatureCards: readonly string[];
  readonly totalWeightedLists: number;
```
new_str:
```ts
  readonly parentArchetype: string;
  readonly sampleSize?: number;
  readonly signatureCards: readonly string[];
  readonly tierBreakdown?: Readonly<Record<string, number>>;
  readonly totalWeightedLists: number;
```

### Edit 2.8: Use the shared db schema and optional sample fields
**File:** `packages/db/src/queries/archetype-profiles-firestore.ts`
old_str:
```ts
import { Effect, Layer, Schema } from "effect";

import { decodeFirestoreDocs } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { ArchetypeProfileQueries } from "./archetype-profiles.js";
import { classifyFirestoreError } from "./errors.js";

const COLLECTION = "archetype_profiles";

const CoreCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  category: Schema.Literal("energy", "pokemon", "trainer"),
  name: Schema.String,
  weightedInclusion: Schema.Number,
});

const VariableCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  inclusion: Schema.Number,
  name: Schema.String,
});

const ArchetypeProfileDocSchema = Schema.Struct({
  archetype: Schema.String,
  coreCards: Schema.Array(CoreCardSchema),
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  parentArchetype: Schema.optionalWith(Schema.String, { default: () => "" }),
  signatureCards: Schema.Array(Schema.String),
  totalWeightedLists: Schema.Number,
  variableCards: Schema.Array(VariableCardSchema),
  variantName: Schema.optionalWith(Schema.String, { default: () => "" }),
});

const decodeDocs = decodeFirestoreDocs(ArchetypeProfileDocSchema);
```
new_str:
```ts
import { ArchetypeProfileSchema } from "@pokedojo/types";
import { Effect, Layer } from "effect";

import { decodeFirestoreDocs } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { ArchetypeProfileQueries } from "./archetype-profiles.js";
import { classifyFirestoreError } from "./errors.js";

const COLLECTION = "archetype_profiles";

const decodeDocs = decodeFirestoreDocs(ArchetypeProfileSchema);
```

### Edit 2.9: Update db decode test expectation
**File:** `packages/db/src/queries/archetype-profiles-firestore.test.ts`
old_str:
```ts
    expect(result).toEqual([{ ...PROFILE, parentArchetype: "", variantName: "" }]);
```
new_str:
```ts
    expect(result).toEqual([{ ...PROFILE, parentArchetype: "", variantName: "" }]);
```

### Edit 2.10: Add optional sample fields to logic profile type
**File:** `packages/logic/src/deck-audit/types.ts`
old_str:
```ts
  readonly parentArchetype: string;
  readonly signatureCards: readonly string[];
  readonly totalWeightedLists: number;
```
new_str:
```ts
  readonly parentArchetype: string;
  readonly sampleSize?: number;
  readonly signatureCards: readonly string[];
  readonly tierBreakdown?: Readonly<Record<string, number>>;
  readonly totalWeightedLists: number;
```

### GREEN
```bash
pnpm --filter @pokedojo/types test -- archetype-profile && pnpm --filter @pokedojo/db test -- archetype-profiles-firestore && pnpm --filter @pokedojo/ingest test -- pass-filter-weight pass-group-variant
# Expected: PASS.
```

### Commit
```bash
git add packages/types/src/archetype-profile.ts packages/types/src/archetype-profile.test.ts packages/types/src/index.ts packages/db/src/queries/archetype-profiles.ts packages/db/src/queries/archetype-profiles-firestore.ts packages/db/src/queries/archetype-profiles-firestore.test.ts packages/logic/src/deck-audit/types.ts apps/ingest/src/transform/archetype-profiler/types.ts && git commit -m "feat(archetype-profiler): add profile provenance fields" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 3: Switching the profiler to a full-window deduplicated read
**Files:** `apps/ingest/src/transform/archetype-profiler/pipeline.ts`, `apps/ingest/src/transform/archetype-profiler/pipeline.test.ts`

### Edit 3.1: Add pipeline RED test
**File:** `apps/ingest/src/transform/archetype-profiler/pipeline.test.ts`
new file contents:
```ts
import { describe, expect, it } from "vitest";

import { makeArchetypeProfilerPipeline } from "./pipeline.js";

describe("makeArchetypeProfilerPipeline", () => {
  it("reads the full decklist window with source-item deduplication", () => {
    const pipeline = makeArchetypeProfilerPipeline();
    const query = pipeline.inputQuery({});

    expect(pipeline.useWatermark).toBe(false);
    expect(query).toMatchObject({
      contentType: "deck_list",
      dedupBySourceItem: true,
      limit: 50_000,
      source: "limitless",
    });
    expect(query.since).toBeUndefined();
  });
});
```

### RED
```bash
pnpm --filter @pokedojo/ingest test -- pipeline
# Expected: FAIL because the profiler still uses the watermark and a 10000-row default limit.
```

### Edit 3.2: Configure full-window deduped input
**File:** `apps/ingest/src/transform/archetype-profiler/pipeline.ts`
old_str:
```ts
    inputQuery: (params) => ({
      contentType: "deck_list",
      limit: typeof params.limit === "number" ? params.limit : 10000,
      since: typeof params.since === "string" ? params.since : undefined,
      source: "limitless",
    }),
```
new_str:
```ts
    inputQuery: (params) => ({
      contentType: "deck_list",
      dedupBySourceItem: true,
      limit: typeof params.limit === "number" ? params.limit : 50_000,
      source: "limitless",
    }),
```

### Edit 3.3: Disable watermark gating
**File:** `apps/ingest/src/transform/archetype-profiler/pipeline.ts`
old_str:
```ts
    schedule: "0 6 * * 0",
    sink,
  };
```
new_str:
```ts
    schedule: "0 6 * * 0",
    sink,
    useWatermark: false,
  };
```

### GREEN
```bash
pnpm --filter @pokedojo/ingest test -- pipeline
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/transform/archetype-profiler/pipeline.ts apps/ingest/src/transform/archetype-profiler/pipeline.test.ts && git commit -m "fix(archetype-profiler): read full deduped decklist window" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 4: Applying the distinct-list floor in pass 1
**Files:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts`, `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.test.ts`

### Edit 4.1: Add pass 1 RED tests
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.test.ts`
old_str:
```ts
  it("preserves archetype and card data in output", async () => {
```
new_str:
```ts
  it("applies minDistinctLists using distinct source item IDs", async () => {
    const ctx: PassContext = {
      ...mockCtx,
      params: { ...mockCtx.params, minDistinctLists: 2 },
    };

    const duplicateRows = [
      makeItem({ sourceItemId: "same-list" }),
      makeItem({ sourceItemId: "same-list" }),
    ];

    const result = await Effect.runPromise(
      filterWeightPass.execute(duplicateRows, ctx),
    );

    expect(result).toHaveLength(0);
  });

  it("propagates event provenance fields", async () => {
    const items = [makeItem({})];
    items[0].metadata = {
      ...items[0].metadata,
      event_tier: "online",
      platform: "play-limitless",
      player_count: 105,
      tournament_id: "6aad6f9ce905c1db687444f5",
      tournament_url: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5",
    };

    const result = await Effect.runPromise(
      filterWeightPass.execute(items, mockCtx),
    );

    expect(result[0]).toMatchObject({
      eventTier: "online",
      platform: "play-limitless",
      tournamentId: "6aad6f9ce905c1db687444f5",
      tournamentUrl: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5",
    });
  });

  it("preserves archetype and card data in output", async () => {
```

### RED
```bash
pnpm --filter @pokedojo/ingest test -- pass-filter-weight
# Expected: FAIL because pass 1 still floors by weight and does not propagate provenance.
```

### Edit 4.2: Update pass 1 comment
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts`
old_str:
```ts
 * Drops archetypes with fewer than `minWeightedLists` total weight.
```
new_str:
```ts
 * Drops archetypes with fewer than `minDistinctLists` distinct source item IDs.
```

### Edit 4.3: Add provenance metadata fields
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts`
old_str:
```ts
  country: Schema.optional(Schema.String),
  placement: Schema.Number,
  player: Schema.optionalWith(Schema.String, { default: () => "Unknown" }),
```
new_str:
```ts
  country: Schema.optional(Schema.String),
  event_tier: Schema.optional(Schema.String),
  placement: Schema.Number,
  platform: Schema.optional(Schema.String),
  player: Schema.optionalWith(Schema.String, { default: () => "Unknown" }),
  player_count: Schema.optional(Schema.Number),
```

### Edit 4.4: Add tournament provenance metadata fields
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts`
old_str:
```ts
  tournament_date: Schema.String,
  tournament_name: Schema.optionalWith(Schema.String, { default: () => "Unknown" }),
  variant_name: Schema.optionalWith(Schema.String, { default: () => "" }),
```
new_str:
```ts
  tournament_date: Schema.String,
  tournament_id: Schema.optional(Schema.String),
  tournament_name: Schema.optionalWith(Schema.String, { default: () => "Unknown" }),
  tournament_url: Schema.optional(Schema.String),
  variant_name: Schema.optionalWith(Schema.String, { default: () => "" }),
```

### Edit 4.5: Add provenance to output schema
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts`
old_str:
```ts
  cards: Schema.Array(DeckCardSchema),
  placement: Schema.Number,
  player: Schema.String,
  sourceItemId: Schema.String,
```
new_str:
```ts
  cards: Schema.Array(DeckCardSchema),
  eventTier: Schema.optional(Schema.String),
  placement: Schema.Number,
  platform: Schema.optional(Schema.String),
  player: Schema.String,
  sourceItemId: Schema.String,
```

### Edit 4.6: Add tournament provenance to output schema
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts`
old_str:
```ts
  tournamentDate: Schema.String,
  tournamentName: Schema.String,
  variantName: Schema.String,
```
new_str:
```ts
  tournamentDate: Schema.String,
  tournamentId: Schema.optional(Schema.String),
  tournamentName: Schema.String,
  tournamentUrl: Schema.optional(Schema.String),
  variantName: Schema.String,
```

### Edit 4.7: Rename floor param in pass 1
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts`
old_str:
```ts
      const halfLife = typeof params.halfLife === "number" ? params.halfLife : DEFAULTS.halfLife;
      const minWeightedLists = typeof params.minWeightedLists === "number" ? params.minWeightedLists : DEFAULTS.minWeightedLists;
```
new_str:
```ts
      const halfLife = typeof params.halfLife === "number" ? params.halfLife : DEFAULTS.halfLife;
      const minDistinctLists = typeof params.minDistinctLists === "number" ? params.minDistinctLists : DEFAULTS.minDistinctLists;
```

### Edit 4.8: Propagate provenance onto weighted items
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts`
old_str:
```ts
          cards: meta.cards.map((c) => ({
            category: c.category,
            count: c.count,
            name: c.name,
            number: c.number,
            set: c.set,
          })),
          placement: meta.placement,
          player: meta.player,
          sourceItemId: item.source_item_id,
          tournamentDate: meta.tournament_date,
          tournamentName: meta.tournament_name,
          variantName: meta.variant_name,
          weight,
```
new_str:
```ts
          cards: meta.cards.map((c) => ({
            category: c.category,
            count: c.count,
            name: c.name,
            number: c.number,
            set: c.set,
          })),
          eventTier: meta.event_tier,
          placement: meta.placement,
          platform: meta.platform,
          player: meta.player,
          sourceItemId: item.source_item_id,
          tournamentDate: meta.tournament_date,
          tournamentId: meta.tournament_id,
          tournamentName: meta.tournament_name,
          tournamentUrl: meta.tournament_url,
          variantName: meta.variant_name,
          weight,
```

### Edit 4.9: Floor archetypes by distinct list count
**File:** `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts`
old_str:
```ts
      const qualified: WeightedDecklistItem[] = [];
      const qualifiedArchetypes = new Set<string>();
      for (const [archetype, items] of byArchetype) {
        const totalWeight = items.reduce((sum, i) => sum + i.weight, 0);
        if (totalWeight >= minWeightedLists) {
          qualified.push(...items);
          qualifiedArchetypes.add(archetype);
        } else {
          yield* Effect.logDebug(
            `Dropping archetype "${archetype}": totalWeight=${totalWeight.toFixed(1)} < ${minWeightedLists}`,
          );
        }
      }
```
new_str:
```ts
      const qualified: WeightedDecklistItem[] = [];
      const qualifiedArchetypes = new Set<string>();
      for (const [archetype, items] of byArchetype) {
        const distinctLists = new Set(items.map((i) => i.sourceItemId)).size;
        if (distinctLists >= minDistinctLists) {
          qualified.push(...items);
          qualifiedArchetypes.add(archetype);
        } else {
          yield* Effect.logDebug(
            `Dropping archetype "${archetype}": distinctLists=${String(distinctLists)} < ${String(minDistinctLists)}`,
          );
        }
      }
```

### GREEN
```bash
pnpm --filter @pokedojo/ingest test -- pass-filter-weight
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts apps/ingest/src/transform/archetype-profiler/pass-filter-weight.test.ts && git commit -m "fix(archetype-profiler): floor pass one by distinct lists" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 5: Applying the floor and emitting sampleSize/tierBreakdown in pass 2
**Files:** `apps/ingest/src/transform/archetype-profiler/pass-group-variant.ts`, `apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts`

### Edit 5.1: Add pass 2 RED tests
**File:** `apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts`
old_str:
```ts
  it("handles multiple archetypes", async () => {
```
new_str:
```ts
  it("uses distinct source item IDs for sampleSize and the floor", async () => {
    const items = [
      makeItem({ sourceItemId: "same-list" }),
      makeItem({ sourceItemId: "same-list", weight: 100 }),
    ];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 2 } }),
    );

    expect(result).toHaveLength(0);
  });

  it("emits sample size and tier breakdown from distinct lists", async () => {
    const items = [
      makeItem({ eventTier: "online", sourceItemId: "one" }),
      makeItem({ eventTier: "online", sourceItemId: "one", weight: 0.5 }),
      makeItem({ eventTier: "regional", sourceItemId: "two" }),
      makeItem({ eventTier: undefined, sourceItemId: "three" }),
    ];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 3 } }),
    );

    expect(result[0].sampleSize).toBe(3);
    expect(result[0].tierBreakdown).toEqual({ official: 1, online: 1, regional: 1 });
  });

  it("handles multiple archetypes", async () => {
```

### RED
```bash
pnpm --filter @pokedojo/ingest test -- pass-group-variant
# Expected: FAIL because pass 2 floors by total weight and omits sample fields.
```

### Edit 5.2: Add sample fields to profile output schema
**File:** `apps/ingest/src/transform/archetype-profiler/pass-group-variant.ts`
old_str:
```ts
  parentArchetype: Schema.String,
  signatureCards: Schema.Array(Schema.String),
  totalWeightedLists: Schema.Number,
```
new_str:
```ts
  parentArchetype: Schema.String,
  sampleSize: Schema.optional(Schema.Number),
  signatureCards: Schema.Array(Schema.String),
  tierBreakdown: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Number })),
  totalWeightedLists: Schema.Number,
```

### Edit 5.3: Rename floor param in pass 2
**File:** `apps/ingest/src/transform/archetype-profiler/pass-group-variant.ts`
old_str:
```ts
      const coreThreshold = typeof ctx.params.coreThreshold === "number" ? ctx.params.coreThreshold : DEFAULTS.coreThreshold;
      const minWeightedLists = typeof ctx.params.minWeightedLists === "number" ? ctx.params.minWeightedLists : DEFAULTS.minWeightedLists;
```
new_str:
```ts
      const coreThreshold = typeof ctx.params.coreThreshold === "number" ? ctx.params.coreThreshold : DEFAULTS.coreThreshold;
      const minDistinctLists = typeof ctx.params.minDistinctLists === "number" ? ctx.params.minDistinctLists : DEFAULTS.minDistinctLists;
```

### Edit 5.4: Floor each variant group by distinct lists
**File:** `apps/ingest/src/transform/archetype-profiler/pass-group-variant.ts`
old_str:
```ts
        const totalWeightedLists = items.reduce((sum, i) => sum + i.weight, 0);
        if (totalWeightedLists < minWeightedLists) {
          yield* Effect.logDebug(
            `Dropping "${archetype}": totalWeightedLists=${totalWeightedLists.toFixed(1)} < ${minWeightedLists}`,
          );
          continue;
        }
```
new_str:
```ts
        const totalWeightedLists = items.reduce((sum, i) => sum + i.weight, 0);
        const distinctItemsById = new Map<string, WeightedDecklistItem>();
        for (const item of items) {
          if (!distinctItemsById.has(item.sourceItemId)) {
            distinctItemsById.set(item.sourceItemId, item);
          }
        }
        const sampleSize = distinctItemsById.size;
        if (sampleSize < minDistinctLists) {
          yield* Effect.logDebug(
            `Dropping "${archetype}": sampleSize=${String(sampleSize)} < ${String(minDistinctLists)}`,
          );
          continue;
        }
        const tierBreakdown = buildTierBreakdown([...distinctItemsById.values()]);
```

### Edit 5.5: Include sample fields on profiles
**File:** `apps/ingest/src/transform/archetype-profiler/pass-group-variant.ts`
old_str:
```ts
          parentArchetype,
          signatureCards,
          totalWeightedLists,
          variableCards,
```
new_str:
```ts
          parentArchetype,
          sampleSize,
          signatureCards,
          tierBreakdown,
          totalWeightedLists,
          variableCards,
```

### Edit 5.6: Add tier breakdown helper
**File:** `apps/ingest/src/transform/archetype-profiler/pass-group-variant.ts`
old_str:
```ts
export const groupVariantPass: Pass<WeightedDecklistItem, ArchetypeProfile> = {
```
new_str:
```ts
function buildTierBreakdown(items: readonly WeightedDecklistItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const tier = item.eventTier ?? "official";
    counts[tier] = (counts[tier] ?? 0) + 1;
  }
  return counts;
}

export const groupVariantPass: Pass<WeightedDecklistItem, ArchetypeProfile> = {
```

### GREEN
```bash
pnpm --filter @pokedojo/ingest test -- pass-group-variant
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/transform/archetype-profiler/pass-group-variant.ts apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts && git commit -m "fix(archetype-profiler): emit distinct sample metadata" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 6: Stamping event tier on the official decklist source
**Files:** `apps/ingest/src/sources/limitless-decklist-source.ts`, `apps/ingest/src/sources/limitless-decklist-source.test.ts`

### Edit 6.1: Add RED assertions for official provenance
**File:** `apps/ingest/src/sources/limitless-decklist-source.test.ts`
old_str:
```ts
      expect(units[0].metadata).toMatchObject({
        archetype: "Dragapult Dusknoir",
        placement: 1,
        player: "Hiromu Sasaki",
        tournament_id: "550",
        variant_id: 3,
        variant_name: "Dragapult Dusknoir",
      });
```
new_str:
```ts
      expect(units[0].metadata).toMatchObject({
        archetype: "Dragapult Dusknoir",
        event_tier: "regional",
        placement: 1,
        platform: "official",
        player: "Hiromu Sasaki",
        player_count: 959,
        tournament_id: "550",
        tournament_url: "https://limitlesstcg.com/tournaments/550",
        variant_id: 3,
        variant_name: "Dragapult Dusknoir",
      });
```

### Edit 6.2: Expect one listing fetch per official tier
**File:** `apps/ingest/src/sources/limitless-decklist-source.test.ts`
old_str:
```ts
      // 2 tournaments × 2 deck links each (row 3 has no list link) = 4 units
      expect(units.length).toBe(4);
```
new_str:
```ts
      expect(fetchMock.mock.calls.filter((call) => String(call[0]).includes("/tournaments?type=")).map((call) => call[0])).toEqual([
        "https://limitlesstcg.com/tournaments?type=worlds&format=standard&time=3months",
        "https://limitlesstcg.com/tournaments?type=international&format=standard&time=3months",
        "https://limitlesstcg.com/tournaments?type=regional&format=standard&time=3months",
        "https://limitlesstcg.com/tournaments?type=special&format=standard&time=3months",
      ]);
      expect(units.length).toBe(16);
```

### Edit 6.3: Add work provenance assertion
**File:** `apps/ingest/src/sources/limitless-decklist-source.test.ts`
old_str:
```ts
      expect(row.metadata.deck_image_url).toBe("https://s3.limitlesstcg.com/decklists/27431.png");
```
new_str:
```ts
      expect(row.metadata.deck_image_url).toBe("https://s3.limitlesstcg.com/decklists/27431.png");
      expect(row.metadata.event_tier).toBe("regional");
      expect(row.metadata.platform).toBe("official");
      expect(row.metadata.player_count).toBe(959);
      expect(row.metadata.tournament_url).toBe("https://limitlesstcg.com/tournaments/550");
```

### RED
```bash
pnpm --filter @pokedojo/ingest test -- limitless-decklist-source
# Expected: FAIL because official decklists are fetched with a combined URL and do not stamp provenance.
```

### Edit 6.4: Replace official source constants
**File:** `apps/ingest/src/sources/limitless-decklist-source.ts`
old_str:
```ts
const OFFICIAL_EVENT_TYPES = "regional,international,worlds,special";
const OFFICIAL_TOURNAMENTS_URL =
  `${OFFICIAL_BASE}/tournaments?type=${encodeURIComponent(OFFICIAL_EVENT_TYPES)}&format=standard&time=3months`;
```
new_str:
```ts
const OFFICIAL_EVENT_TYPES = ["worlds", "international", "regional", "special"] as const;
```

### Edit 6.5: Fetch official listing once per tier and capture listing metadata
**File:** `apps/ingest/src/sources/limitless-decklist-source.ts`
old_str:
```ts
          // Step 1: Fetch tournaments list (same URL as tournament source)
          const tournamentsRes = await fetch(OFFICIAL_TOURNAMENTS_URL);
          if (!tournamentsRes.ok) {
            return Promise.reject(new Error(`HTTP ${tournamentsRes.status} fetching tournaments`));
          }
          const tournamentsHtml = await tournamentsRes.text();
          const $tournaments = cheerio.load(tournamentsHtml);

          // Extract tournament IDs
          const tournamentIds: { date: string; id: string; name: string }[] = [];
          $tournaments("tr[data-date][data-name]").each((_, row) => {
            const $row = $tournaments(row);
            const name = $row.attr("data-name") ?? "";
            const date = $row.attr("data-date") ?? "";
            const link = $row.find('a[href^="/tournaments/"]').attr("href") ?? "";
            const idMatch = /\/tournaments\/(\d+)/.exec(link);
            const id = idMatch?.[1] ?? "";
            if (id) tournamentIds.push({ date, id, name });
          });
```
new_str:
```ts
          const tournamentIds: { date: string; eventTier: string; id: string; name: string; playerCount: number; tournamentUrl: string }[] = [];

          for (const tier of OFFICIAL_EVENT_TYPES) {
            const tournamentsUrl = `${OFFICIAL_BASE}/tournaments?type=${tier}&format=standard&time=3months`;
            const tournamentsRes = await fetch(tournamentsUrl);
            if (!tournamentsRes.ok) {
              return Promise.reject(new Error(`HTTP ${tournamentsRes.status} fetching tournaments`));
            }
            const tournamentsHtml = await tournamentsRes.text();
            const $tournaments = cheerio.load(tournamentsHtml);

            $tournaments("tr[data-date][data-name]").each((_, row) => {
              const $row = $tournaments(row);
              const name = $row.attr("data-name") ?? "";
              const date = $row.attr("data-date") ?? "";
              const players = Number.parseInt($row.attr("data-players") ?? "", 10);
              const link = $row.find('a[href^="/tournaments/"]').attr("href") ?? "";
              const idMatch = /\/tournaments\/(\d+)/.exec(link);
              const id = idMatch?.[1] ?? "";
              if (id) {
                tournamentIds.push({
                  date,
                  eventTier: tier,
                  id,
                  name,
                  playerCount: Number.isNaN(players) ? 0 : players,
                  tournamentUrl: `${OFFICIAL_BASE}/tournaments/${id}`,
                });
              }
            });
          }
```

### Edit 6.6: Stamp official provenance on units
**File:** `apps/ingest/src/sources/limitless-decklist-source.ts`
old_str:
```ts
                  country,
                  placement,
                  player,
                  tournament_date: tournament.date,
                  tournament_id: tournament.id,
                  tournament_name: tournament.name,
                  variant_id: variantId,
```
new_str:
```ts
                  country,
                  event_tier: tournament.eventTier,
                  placement,
                  platform: "official",
                  player,
                  player_count: tournament.playerCount,
                  tournament_date: tournament.date,
                  tournament_id: tournament.id,
                  tournament_name: tournament.name,
                  tournament_url: tournament.tournamentUrl,
                  variant_id: variantId,
```

### Edit 6.7: Read provenance in work
**File:** `apps/ingest/src/sources/limitless-decklist-source.ts`
old_str:
```ts
        const country = typeof meta.country === "string" ? meta.country : "";
```
new_str:
```ts
        const country = typeof meta.country === "string" ? meta.country : "";
        const eventTier = typeof meta.event_tier === "string" ? meta.event_tier : undefined;
        const platform = typeof meta.platform === "string" ? meta.platform : undefined;
        const playerCount = typeof meta.player_count === "number" ? meta.player_count : undefined;
        const tournamentUrl = typeof meta.tournament_url === "string" ? meta.tournament_url : undefined;
```

### Edit 6.8: Copy provenance into deckData
**File:** `apps/ingest/src/sources/limitless-decklist-source.ts`
old_str:
```ts
          deck_image_url: `https://s3.limitlesstcg.com/decklists/${unit.id}.png`,
          placement,
          player,
```
new_str:
```ts
          deck_image_url: `https://s3.limitlesstcg.com/decklists/${unit.id}.png`,
          event_tier: eventTier,
          placement,
          platform,
          player,
          player_count: playerCount,
```

### Edit 6.9: Copy tournament URL into deckData
**File:** `apps/ingest/src/sources/limitless-decklist-source.ts`
old_str:
```ts
          tournament_id: tournamentId,
          tournament_name: tournamentName,
          variant_id: variantId,
```
new_str:
```ts
          tournament_id: tournamentId,
          tournament_name: tournamentName,
          tournament_url: tournamentUrl,
          variant_id: variantId,
```

### GREEN
```bash
pnpm --filter @pokedojo/ingest test -- limitless-decklist-source
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/sources/limitless-decklist-source.ts apps/ingest/src/sources/limitless-decklist-source.test.ts && git commit -m "feat(ingest): stamp official decklist provenance" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 7: Parsing the play.limitlesstcg.com completed-tournaments listing
**Files:** `apps/ingest/src/sources/limitless-play/parse-listing.ts`, `apps/ingest/src/sources/limitless-play/parse-listing.test.ts`

### Edit 7.1: Add listing parser RED test
**File:** `apps/ingest/src/sources/limitless-play/parse-listing.test.ts`
new file contents:
```ts
import { describe, expect, it } from "vitest";

import { buildCompletedTournamentsUrl, parseCompletedTournamentListing } from "./parse-listing.js";

const LISTING_HTML = `
<table>
  <tr data-date="2026-09-19T18:00:00.000Z" data-name="PokeMagee Weekly - 30th Celebration" data-organizer="MageeTCG Weekly" data-format="4" data-players="105" data-winner="Winner">
    <td><a href="/tournament/6aad6f9ce905c1db687444f5/standings">Standings</a></td>
  </tr>
  <tr data-date="2026-09-18T18:00:00.000Z" data-name="No link" data-organizer="MageeTCG Weekly" data-format="4" data-players="80" data-winner="Winner">
    <td>No standings</td>
  </tr>
</table>`;

describe("parseCompletedTournamentListing", () => {
  it("extracts completed Standard tournament rows", () => {
    expect(parseCompletedTournamentListing(LISTING_HTML)).toEqual([
      {
        date: "2026-09-19",
        hexId: "6aad6f9ce905c1db687444f5",
        name: "PokeMagee Weekly - 30th Celebration",
        organizer: "MageeTCG Weekly",
        playerCount: 105,
        standingsPath: "/tournament/6aad6f9ce905c1db687444f5/standings",
      },
    ]);
  });
});

describe("buildCompletedTournamentsUrl", () => {
  it("builds the listing URL with fixed filters", () => {
    expect(buildCompletedTournamentsUrl({ page: 2, type: "online" })).toBe(
      "https://play.limitlesstcg.com/tournaments/completed?game=PTCG&format=STANDARD&type=online&time=4weeks&show=100&page=2",
    );
  });
});
```

### RED
```bash
pnpm --filter @pokedojo/ingest test -- parse-listing
# Expected: FAIL because the listing parser module does not exist.
```

### Edit 7.2: Create listing parser
**File:** `apps/ingest/src/sources/limitless-play/parse-listing.ts`
new file contents:
```ts
import * as cheerio from "cheerio";

export interface CompletedTournamentListing {
  readonly date: string;
  readonly hexId: string;
  readonly name: string;
  readonly organizer: string;
  readonly playerCount: number;
  readonly standingsPath: string;
}

export interface CompletedTournamentsUrlParams {
  readonly page: number;
  readonly type: "irl" | "online";
}

export const PLAY_BASE = "https://play.limitlesstcg.com";

export function buildCompletedTournamentsUrl(params: CompletedTournamentsUrlParams): string {
  const search = new URLSearchParams({
    format: "STANDARD",
    game: "PTCG",
    page: String(params.page),
    show: "100",
    time: "4weeks",
    type: params.type,
  });
  return `${PLAY_BASE}/tournaments/completed?${search.toString()}`;
}

export function parseCompletedTournamentListing(html: string): CompletedTournamentListing[] {
  const $ = cheerio.load(html);
  const rows: CompletedTournamentListing[] = [];

  $("tr[data-date][data-name]").each((_, row) => {
    const $row = $(row);
    const standingsPath = $row.find('a[href*="/standings"]').attr("href") ?? "";
    const match = /^\/tournament\/([a-f0-9]+)\/standings$/.exec(standingsPath);
    if (match === null) return;

    const rawDate = $row.attr("data-date") ?? "";
    const playerCount = Number.parseInt($row.attr("data-players") ?? "", 10);

    rows.push({
      date: rawDate.slice(0, 10),
      hexId: match[1],
      name: $row.attr("data-name") ?? "",
      organizer: $row.attr("data-organizer") ?? "",
      playerCount: Number.isNaN(playerCount) ? 0 : playerCount,
      standingsPath,
    });
  });

  return rows;
}
```

### GREEN
```bash
pnpm --filter @pokedojo/ingest test -- parse-listing
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/sources/limitless-play/parse-listing.ts apps/ingest/src/sources/limitless-play/parse-listing.test.ts && git commit -m "feat(ingest): parse Limitless Play listings" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 8: Parsing the metagame and standings pages
**Files:** `apps/ingest/src/sources/limitless-play/parse-standings.ts`, `apps/ingest/src/sources/limitless-play/parse-standings.test.ts`

### Edit 8.1: Add standings parser RED tests
**File:** `apps/ingest/src/sources/limitless-play/parse-standings.test.ts`
new file contents:
```ts
import { describe, expect, it } from "vitest";

import { parseMetagameNames, parseStandings } from "./parse-standings.js";

const METAGAME_HTML = `
<table>
  <tr><td></td><td>14</td><td>Dragapult</td><td>13.33%</td><td><a href="/tournament/abc/metagame/dragapult-ex">View</a></td></tr>
  <tr><td></td><td>2</td><td>Other</td><td>1.90%</td><td><a href="/tournament/abc/metagame/other">View</a></td></tr>
</table>`;

const STANDINGS_HTML = `
<table>
  <tr data-placing="1" data-name="BubbleKai" data-country="US">
    <td><a href="/tournament/abc/player/bubblekai">BubbleKai</a></td>
    <td><a href="/tournament/abc/metagame/dragapult-ex">Dragapult</a></td>
    <td><a href="/tournament/abc/player/bubblekai/decklist">Decklist</a></td>
  </tr>
  <tr data-placing="2" data-name="No List" data-country="CA">
    <td><a href="/tournament/abc/player/no-list">No List</a></td>
    <td><a href="/tournament/abc/metagame/dragapult-ex">Dragapult</a></td>
  </tr>
</table>`;

describe("parseMetagameNames", () => {
  it("maps metagame slug to row display name and skips other", () => {
    expect(parseMetagameNames(METAGAME_HTML)).toEqual(new Map([["dragapult-ex", "Dragapult"]]));
  });
});

describe("parseStandings", () => {
  it("extracts standings rows with decklist links", () => {
    expect(parseStandings(STANDINGS_HTML)).toEqual([
      {
        archetypeSlug: "dragapult-ex",
        country: "US",
        decklistPath: "/tournament/abc/player/bubblekai/decklist",
        placing: 1,
        player: "BubbleKai",
        playerSlug: "bubblekai",
      },
    ]);
  });
});
```

### RED
```bash
pnpm --filter @pokedojo/ingest test -- parse-standings
# Expected: FAIL because the standings parser module does not exist.
```

### Edit 8.2: Create standings parser
**File:** `apps/ingest/src/sources/limitless-play/parse-standings.ts`
new file contents:
```ts
import * as cheerio from "cheerio";

export interface StandingDecklistRow {
  readonly archetypeSlug: string;
  readonly country: string;
  readonly decklistPath: string;
  readonly placing: number;
  readonly player: string;
  readonly playerSlug: string;
}

export function parseMetagameNames(html: string): Map<string, string> {
  const $ = cheerio.load(html);
  const names = new Map<string, string>();

  $('a[href*="/metagame/"]').each((_, link) => {
    const href = $(link).attr("href") ?? "";
    const match = /\/metagame\/([^/?#]+)/.exec(href);
    const slug = match?.[1] ?? "";
    if (slug === "" || slug === "other") return;

    const row = $(link).closest("tr");
    const displayName = row.find("td").filter((_i, cell) => $(cell).text().trim().length > 0).eq(2).text().trim();
    if (displayName !== "") {
      names.set(slug, displayName);
    }
  });

  return names;
}

export function parseStandings(html: string): StandingDecklistRow[] {
  const $ = cheerio.load(html);
  const rows: StandingDecklistRow[] = [];

  $("tr[data-placing][data-name]").each((_, row) => {
    const $row = $(row);
    const decklistPath = $row.find('a[href$="/decklist"]').attr("href") ?? "";
    if (decklistPath === "") return;

    const playerPath = $row.find('a[href*="/player/"]').not('[href$="/decklist"]').attr("href") ?? "";
    const playerMatch = /\/player\/([^/?#]+)/.exec(playerPath);
    const metaPath = $row.find('a[href*="/metagame/"]').attr("href") ?? "";
    const metaMatch = /\/metagame\/([^/?#]+)/.exec(metaPath);
    const placing = Number.parseInt($row.attr("data-placing") ?? "", 10);

    if (playerMatch === null || metaMatch === null || Number.isNaN(placing)) return;

    rows.push({
      archetypeSlug: metaMatch[1],
      country: $row.attr("data-country") ?? "",
      decklistPath,
      placing,
      player: $row.attr("data-name") ?? "",
      playerSlug: playerMatch[1],
    });
  });

  return rows;
}
```

### GREEN
```bash
pnpm --filter @pokedojo/ingest test -- parse-standings
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/sources/limitless-play/parse-standings.ts apps/ingest/src/sources/limitless-play/parse-standings.test.ts && git commit -m "feat(ingest): parse Limitless Play standings" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 9: Parsing the online decklist page
**Files:** `apps/ingest/src/sources/limitless-play/parse-decklist.ts`, `apps/ingest/src/sources/limitless-play/parse-decklist.test.ts`

### Edit 9.1: Add decklist parser RED test
**File:** `apps/ingest/src/sources/limitless-play/parse-decklist.test.ts`
new file contents:
```ts
import { describe, expect, it } from "vitest";

import { EmptyDecklistError, parsePlayDecklist } from "./parse-decklist.js";

const DECKLIST_HTML = `
<div class="decklist">
  <div class="column"><div class="cards"><div class="heading">Pokémon (20)</div>
    <p><a href="https://limitlesstcg.com/cards/MEG/104" target="_blank">4 Mega Kangaskhan ex (MEG-104)</a></p>
  </div></div>
  <div class="column"><div class="cards"><div class="heading">Trainer (27)</div>
    <p><a href="https://limitlesstcg.com/cards/SCR/133" target="_blank">4 Crispin</a></p>
  </div></div>
  <div class="column"><div class="cards"><div class="heading">Energy (13)</div>
    <p><a href="https://limitlesstcg.com/cards/SVE/5" target="_blank">5 Basic Psychic Energy (SVE-5)</a></p>
  </div></div>
</div>`;

describe("parsePlayDecklist", () => {
  it("parses cards from the play decklist markup", () => {
    expect(parsePlayDecklist(DECKLIST_HTML)).toEqual({
      cards: [
        { category: "pokemon", count: 4, name: "Mega Kangaskhan ex", number: "104", set: "MEG" },
        { category: "trainer", count: 4, name: "Crispin", number: "133", set: "SCR" },
        { category: "energy", count: 5, name: "Basic Psychic Energy", number: "5", set: "SVE" },
      ],
    });
  });

  it("throws EmptyDecklistError when no cards parse", () => {
    expect(() => parsePlayDecklist("<div class=\"decklist\"></div>")).toThrow(EmptyDecklistError);
  });
});
```

### RED
```bash
pnpm --filter @pokedojo/ingest test -- parse-decklist
# Expected: FAIL because the decklist parser module does not exist.
```

### Edit 9.2: Create decklist parser
**File:** `apps/ingest/src/sources/limitless-play/parse-decklist.ts`
new file contents:
```ts
import * as cheerio from "cheerio";
import { Data } from "effect";

export interface ParsedPlayDecklist {
  readonly cards: readonly PlayDecklistCard[];
}

export interface PlayDecklistCard {
  readonly category: "energy" | "pokemon" | "trainer";
  readonly count: number;
  readonly name: string;
  readonly number: string;
  readonly set: string;
}

export class EmptyDecklistError extends Data.TaggedError("EmptyDecklistError")<{
  readonly message: string;
}> {}

export function parsePlayDecklist(html: string): ParsedPlayDecklist {
  const $ = cheerio.load(html);
  const cards: PlayDecklistCard[] = [];

  $(".decklist .cards").each((_, group) => {
    const heading = $(group).find(".heading").first().text().trim().toLowerCase();
    const category = parseCategory(heading);
    if (category === null) return;

    $(group).find("p a[href*='/cards/'], p a[href*='limitlesstcg.com/cards/']").each((_, link) => {
      const text = $(link).text().trim();
      const countMatch = /^(\d+)\s+(.+)$/.exec(text);
      const href = $(link).attr("href") ?? "";
      const hrefMatch = /\/cards\/([^/]+)\/([^/?#]+)/.exec(href);
      if (countMatch === null || hrefMatch === null) return;

      cards.push({
        category,
        count: Number.parseInt(countMatch[1], 10),
        name: countMatch[2].replace(/\s+\([A-Z0-9.]+-[^)]+\)$/, ""),
        number: hrefMatch[2],
        set: hrefMatch[1],
      });
    });
  });

  if (cards.length === 0) {
    throw new EmptyDecklistError({ message: "empty decklist" });
  }

  return { cards };
}

function parseCategory(heading: string): PlayDecklistCard["category"] | null {
  if (heading.includes("pokémon") || heading.includes("pokemon")) return "pokemon";
  if (heading.includes("trainer")) return "trainer";
  if (heading.includes("energy")) return "energy";
  return null;
}
```

### GREEN
```bash
pnpm --filter @pokedojo/ingest test -- parse-decklist
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/sources/limitless-play/parse-decklist.ts apps/ingest/src/sources/limitless-play/parse-decklist.test.ts && git commit -m "feat(ingest): parse Limitless Play decklists" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 10: Assembling the limitless-play-decklists source (discover)
**Files:** `apps/ingest/src/sources/limitless-play-decklist-source.ts`, `apps/ingest/src/sources/limitless-play-decklist-source.test.ts`

### Edit 10.1: Add discover RED test
**File:** `apps/ingest/src/sources/limitless-play-decklist-source.test.ts`
new file contents:
```ts
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { makeLimitlessPlayDecklistSource } from "./limitless-play-decklist-source.js";

const bqIngest = {
  mergeItems: vi.fn(() => Effect.succeed({ insertedCount: 1, mergedCount: 1, updatedCount: 0 })),
} satisfies Pick<BigQueryIngest, "mergeItems">;

const LISTING_HTML = `
<table><tr data-date="2026-09-19T18:00:00.000Z" data-name="PokeMagee Weekly" data-organizer="MageeTCG Weekly" data-format="4" data-players="105" data-winner="Winner"><td><a href="/tournament/6aad6f9ce905c1db687444f5/standings">Standings</a></td></tr></table>`;
const EMPTY_LISTING_HTML = "<table></table>";
const METAGAME_HTML = `<table><tr><td></td><td>14</td><td>Dragapult</td><td>13.33%</td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">View</a></td></tr></table>`;
const STANDINGS_HTML = `<table><tr data-placing="1" data-name="BubbleKai" data-country="US"><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai">BubbleKai</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">Dragapult</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist">Decklist</a></td></tr></table>`;

describe("limitless-play-decklists discover", () => {
  it("discovers online and irl tournament decklist units with metadata", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("type=online") && url.includes("page=1")) return Promise.resolve({ ok: true, text: () => Promise.resolve(LISTING_HTML) });
      if (url.includes("type=online") && url.includes("page=2")) return Promise.resolve({ ok: true, text: () => Promise.resolve(EMPTY_LISTING_HTML) });
      if (url.includes("type=irl")) return Promise.resolve({ ok: true, text: () => Promise.resolve(EMPTY_LISTING_HTML) });
      if (url.endsWith("/metagame")) return Promise.resolve({ ok: true, text: () => Promise.resolve(METAGAME_HTML) });
      if (url.endsWith("/standings")) return Promise.resolve({ ok: true, text: () => Promise.resolve(STANDINGS_HTML) });
      return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve("") });
    });
    vi.stubGlobal("fetch", fetchMock);

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const units = await Effect.runPromise(source.discover({ lastRun: null, params: { delayMs: 0, maxPages: 2 } }));

    expect(units).toEqual([
      {
        id: "6aad6f9ce905c1db687444f5:bubblekai",
        metadata: {
          archetype: "Dragapult",
          archetype_slug: "dragapult-ex",
          country: "US",
          decklist_path: "/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist",
          event_tier: "online",
          organizer: "MageeTCG Weekly",
          placement: 1,
          platform: "online",
          player: "BubbleKai",
          player_count: 105,
          player_slug: "bubblekai",
          tournament_date: "2026-09-19",
          tournament_id: "6aad6f9ce905c1db687444f5",
          tournament_name: "PokeMagee Weekly",
          tournament_url: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5",
        },
      },
    ]);

    vi.unstubAllGlobals();
  });
});
```

### RED
```bash
pnpm --filter @pokedojo/ingest test -- limitless-play-decklist-source
# Expected: FAIL because the source module does not exist.
```

### Edit 10.2: Create source discover implementation with work stub
**File:** `apps/ingest/src/sources/limitless-play-decklist-source.ts`
new file contents:
```ts
import type { WorkContext } from "@pokedojo/ingest-framework/src/source.js";
import type { IngestRun, WorkUnit } from "@pokedojo/ingest-framework";

import {
  createWatermarkedSource,
  DiscoverError,
  type WatermarkedDiscoverContext,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { buildCompletedTournamentsUrl, PLAY_BASE, parseCompletedTournamentListing } from "./limitless-play/parse-listing.js";
import { parseMetagameNames, parseStandings } from "./limitless-play/parse-standings.js";

export const LIMITLESS_PLAY_USER_AGENT = "PokeDojoBot/1.0 (+https://pokedojo.pro)";

interface LimitlessPlayDecklistParams {
  readonly delayMs?: number;
  readonly force?: boolean;
  readonly maxPages?: number;
  readonly maxTournaments?: number;
}

interface CompletedTournamentWatermarkEntry {
  readonly date: string;
  readonly id: string;
}

interface LimitlessPlayWatermark {
  readonly completedTournamentIds?: readonly CompletedTournamentWatermarkEntry[];
  readonly syncedAt?: string;
}

interface PlayDecklistMetadata {
  readonly archetype: string;
  readonly archetype_slug: string;
  readonly country: string;
  readonly decklist_path: string;
  readonly event_tier: "irl" | "online";
  readonly organizer: string;
  readonly placement: number;
  readonly platform: "online";
  readonly player: string;
  readonly player_count: number;
  readonly player_slug: string;
  readonly tournament_date: string;
  readonly tournament_id: string;
  readonly tournament_name: string;
  readonly tournament_url: string;
}

export const makeLimitlessPlayDecklistSource = (deps: {
  readonly bqIngest: Pick<BigQueryIngest, "mergeItems">;
}) => {
  const source = createWatermarkedSource<LimitlessPlayDecklistParams>({
    discoverItems: (ctx: WatermarkedDiscoverContext<LimitlessPlayDecklistParams>) =>
      Effect.gen(function* () {
        const params = normalizeParams(ctx.params);
        const previousIds = readCompletedTournamentIds(ctx.lastRun);
        const tournaments: { date: string; eventTier: "irl" | "online"; hexId: string; name: string; organizer: string; playerCount: number; standingsPath: string }[] = [];

        for (const type of ["online", "irl"] as const) {
          for (let page = 1; page <= params.maxPages; page += 1) {
            const html = yield* fetchText(buildCompletedTournamentsUrl({ page, type }), "listing");
            const pageRows = parseCompletedTournamentListing(html);
            if (pageRows.length === 0) break;
            for (const row of pageRows) {
              if (!params.force && previousIds.has(row.hexId)) continue;
              tournaments.push({ ...row, eventTier: type });
              if (tournaments.length >= params.maxTournaments) break;
            }
            if (tournaments.length >= params.maxTournaments) break;
          }
          if (tournaments.length >= params.maxTournaments) break;
        }

        const units: WorkUnit[] = [];
        for (const tournament of tournaments) {
          if (params.delayMs > 0) yield* Effect.sleep(`${String(params.delayMs)} millis`);
          const metagameHtml = yield* fetchText(`${PLAY_BASE}/tournament/${tournament.hexId}/metagame`, "metagame");
          const metagameNames = parseMetagameNames(metagameHtml);
          if (params.delayMs > 0) yield* Effect.sleep(`${String(params.delayMs)} millis`);
          const standingsHtml = yield* fetchText(`${PLAY_BASE}${tournament.standingsPath}`, "standings");
          const standings = parseStandings(standingsHtml);

          for (const row of standings) {
            const archetype = metagameNames.get(row.archetypeSlug) ?? titleCaseSlug(row.archetypeSlug);
            const metadata: PlayDecklistMetadata = {
              archetype,
              archetype_slug: row.archetypeSlug,
              country: row.country,
              decklist_path: row.decklistPath,
              event_tier: tournament.eventTier,
              organizer: tournament.organizer,
              placement: row.placing,
              platform: "online",
              player: row.player,
              player_count: tournament.playerCount,
              player_slug: row.playerSlug,
              tournament_date: tournament.date,
              tournament_id: tournament.hexId,
              tournament_name: tournament.name,
              tournament_url: `${PLAY_BASE}/tournament/${tournament.hexId}`,
            };
            units.push({ id: `${tournament.hexId}:${row.playerSlug}`, metadata });
          }
        }

        return units;
      }).pipe(
        Effect.mapError((cause) =>
          new DiscoverError({
            cause,
            message: `Failed to discover Limitless Play decklists: ${String(cause)}`,
            source: "limitless-play-decklists",
          }),
        ),
      ),
    displayName: "Limitless Play",
    name: "limitless-play-decklists",
    work: (_unit: WorkUnit, _ctx: WorkContext) => Effect.fail(new WorkError("work not implemented")),
  });

  return {
    ...source,
    computeWatermark: () => Effect.succeed({ completedTournamentIds: [], syncedAt: new Date().toISOString() }),
  };
};

function fetchText(url: string, label: string): Effect.Effect<string, Error> {
  return Effect.gen(function* () {
    const res = yield* Effect.tryPromise({
      catch: (cause) => new Error(`Failed to fetch ${label} ${url}: ${String(cause)}`),
      try: () => fetch(url, { headers: { "User-Agent": LIMITLESS_PLAY_USER_AGENT } }),
    });
    if (!res.ok) return yield* Effect.fail(new Error(`HTTP ${String(res.status)} fetching ${label} ${url}`));
    return yield* Effect.tryPromise({
      catch: (cause) => new Error(`Failed to read ${label} ${url}: ${String(cause)}`),
      try: () => res.text(),
    });
  });
}

function normalizeParams(params: LimitlessPlayDecklistParams): Required<LimitlessPlayDecklistParams> {
  return {
    delayMs: typeof params.delayMs === "number" ? params.delayMs : 250,
    force: params.force === true,
    maxPages: typeof params.maxPages === "number" ? params.maxPages : 20,
    maxTournaments: typeof params.maxTournaments === "number" ? params.maxTournaments : 400,
  };
}

function readCompletedTournamentIds(run: IngestRun | null): ReadonlySet<string> {
  const watermark = readWatermark(run);
  return new Set((watermark.completedTournamentIds ?? []).map((entry) => entry.id));
}

function readWatermark(run: IngestRun | null): LimitlessPlayWatermark {
  if (run?.watermark == null) return {};
  const raw = run.watermark.completedTournamentIds;
  if (!Array.isArray(raw)) return {};
  return {
    completedTournamentIds: raw.flatMap((entry): CompletedTournamentWatermarkEntry[] => {
      if (entry != null && typeof entry === "object" && "id" in entry && "date" in entry && typeof entry.id === "string" && typeof entry.date === "string") {
        return [{ date: entry.date, id: entry.id }];
      }
      return [];
    }),
  };
}

function titleCaseSlug(slug: string): string {
  return slug.split("-").filter((part) => part.length > 0).map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join(" ");
}
```

### GREEN
```bash
pnpm --filter @pokedojo/ingest test -- limitless-play-decklist-source
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/sources/limitless-play-decklist-source.ts apps/ingest/src/sources/limitless-play-decklist-source.test.ts && git commit -m "feat(ingest): discover Limitless Play decklists" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 11: Assembling the source (work + watermark)
**Files:** `apps/ingest/src/sources/limitless-play-decklist-source.ts`, `apps/ingest/src/sources/limitless-play-decklist-source.test.ts`

### Edit 11.1: Add work and watermark RED tests
**File:** `apps/ingest/src/sources/limitless-play-decklist-source.test.ts`
old_str:
```ts
});
```
new_str:
```ts

  it("writes parsed decklists with mergeItems", async () => {
    const decklistHtml = `<div class="decklist"><div class="column"><div class="cards"><div class="heading">Pokémon (1)</div><p><a href="https://limitlesstcg.com/cards/MEG/104">1 Mega Kangaskhan ex (MEG-104)</a></p></div></div></div>`;
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve(decklistHtml) })));
    bqIngest.mergeItems.mockClear();

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const result = await Effect.runPromise(source.work({
      id: "6aad6f9ce905c1db687444f5:bubblekai",
      metadata: {
        archetype: "Dragapult",
        archetype_slug: "dragapult-ex",
        country: "US",
        decklist_path: "/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist",
        event_tier: "online",
        organizer: "MageeTCG Weekly",
        placement: 1,
        platform: "online",
        player: "BubbleKai",
        player_count: 105,
        player_slug: "bubblekai",
        tournament_date: "2026-09-19",
        tournament_id: "6aad6f9ce905c1db687444f5",
        tournament_name: "PokeMagee Weekly",
        tournament_url: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5",
      },
    }, { runId: "run-1", source: "limitless-play-decklists" }));

    expect(result.rowsWritten).toBe(1);
    expect(bqIngest.mergeItems).toHaveBeenCalledWith([
      expect.objectContaining({
        category: "meta-analysis",
        content_type: "deck_list",
        row_id: "limitless:play:6aad6f9ce905c1db687444f5:bubblekai:run-1",
        source: "limitless",
        source_item_id: "6aad6f9ce905c1db687444f5:bubblekai",
        tags: ["dragapult-ex"],
      }),
    ], ["source_item_id", "source", "content_type"]);
    const row = bqIngest.mergeItems.mock.calls[0][0][0];
    expect(row.metadata).toMatchObject({
      cards: [{ category: "pokemon", count: 1, name: "Mega Kangaskhan ex", number: "104", set: "MEG" }],
      source_url: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist",
      total_cards: 1,
      variant_id: null,
      variant_name: "Dragapult",
    });

    vi.unstubAllGlobals();
  });

  it("keeps completed tournament IDs from the last 35 days", async () => {
    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const result = await Effect.runPromise(source.computeWatermark!({
      params: {},
      run: {
        completedAt: new Date("2026-09-20T00:00:00Z"),
        errors: [],
        id: "run-1",
        itemsFailed: 0,
        itemsProcessed: 1,
        metadata: {},
        source: "limitless-play-decklists",
        startedAt: new Date("2026-09-20T00:00:00Z"),
        status: "completed",
        watermark: {
          completedTournamentIds: [
            { date: "2026-09-19", id: "recent" },
            { date: "2026-07-01", id: "old" },
          ],
        },
      },
      succeededIds: ["6aad6f9ce905c1db687444f5:bubblekai"],
    }));

    expect(result.completedTournamentIds).toEqual([
      { date: "2026-09-19", id: "recent" },
      { date: "2026-09-20", id: "6aad6f9ce905c1db687444f5" },
    ]);
  });
});
```

### RED
```bash
pnpm --filter @pokedojo/ingest test -- limitless-play-decklist-source
# Expected: FAIL because work and watermark are stubs.
```

### Edit 11.2: Add imports for work
**File:** `apps/ingest/src/sources/limitless-play-decklist-source.ts`
old_str:
```ts
import type { BigQueryIngest } from "../bigquery/ingest.js";

import { buildCompletedTournamentsUrl, PLAY_BASE, parseCompletedTournamentListing } from "./limitless-play/parse-listing.js";
```
new_str:
```ts
import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { stableContentHash } from "../bigquery/schema.js";
import { EmptyDecklistError, parsePlayDecklist } from "./limitless-play/parse-decklist.js";
import { buildCompletedTournamentsUrl, PLAY_BASE, parseCompletedTournamentListing } from "./limitless-play/parse-listing.js";
```

### Edit 11.3: Replace work stub with real work
**File:** `apps/ingest/src/sources/limitless-play-decklist-source.ts`
old_str:
```ts
    name: "limitless-play-decklists",
    work: (_unit: WorkUnit, _ctx: WorkContext) => Effect.fail(new WorkError("work not implemented")),
  });
```
new_str:
```ts
    name: "limitless-play-decklists",
    work: (unit: WorkUnit, ctx: WorkContext) =>
      Effect.gen(function* () {
        const metadata = readMetadata(unit);
        const sourceUrl = `${PLAY_BASE}${metadata.decklist_path}`;
        const html = yield* fetchText(sourceUrl, "decklist").pipe(
          Effect.mapError((cause) => new WorkError(`Failed to fetch decklist ${unit.id}: ${cause.message}`, cause)),
        );
        const parsed = yield* Effect.sync(() => parsePlayDecklist(html)).pipe(
          Effect.mapError((cause) =>
            cause instanceof EmptyDecklistError
              ? new WorkError(`Empty decklist ${unit.id}`, cause)
              : new WorkError(`Failed to parse decklist ${unit.id}: ${String(cause)}`, cause),
          ),
        );
        const totalCards = parsed.cards.reduce((sum, card) => sum + card.count, 0);
        const deckData = {
          ...metadata,
          cards: parsed.cards,
          source_url: sourceUrl,
          total_cards: totalCards,
          variant_id: null,
          variant_name: metadata.archetype,
        };
        const row: RawItemRow = {
          category: "meta-analysis",
          content_hash: stableContentHash(deckData),
          content_type: "deck_list",
          ingested_at: new Date().toISOString(),
          metadata: deckData,
          published_at: new Date(metadata.tournament_date).toISOString(),
          row_id: `limitless:play:${unit.id}:${ctx.runId}`,
          run_id: ctx.runId,
          source: "limitless",
          source_item_id: unit.id,
          tags: [metadata.archetype_slug],
          title: `${metadata.archetype} by ${metadata.player} (${String(metadata.placement)} - ${metadata.tournament_name})`,
        };
        const result = yield* deps.bqIngest.mergeItems([row], ["source_item_id", "source", "content_type"]).pipe(
          Effect.mapError((cause) => new WorkError(`BigQuery merge failed: ${cause.message}`, cause)),
        );
        return { rowsWritten: result.mergedCount };
      }),
  });
```

### Edit 11.4: Replace watermark stub
**File:** `apps/ingest/src/sources/limitless-play-decklist-source.ts`
old_str:
```ts
  return {
    ...source,
    computeWatermark: () => Effect.succeed({ completedTournamentIds: [], syncedAt: new Date().toISOString() }),
  };
```
new_str:
```ts
  return {
    ...source,
    computeWatermark: (ctx) => Effect.succeed(computeCompletedTournamentWatermark(ctx.run, ctx.succeededIds)),
  };
```

### Edit 11.5: Add metadata and watermark helpers
**File:** `apps/ingest/src/sources/limitless-play-decklist-source.ts`
old_str:
```ts
function titleCaseSlug(slug: string): string {
```
new_str:
```ts
function readMetadata(unit: WorkUnit): PlayDecklistMetadata {
  const meta = unit.metadata;
  if (meta == null) return fallbackMetadata(unit.id);
  return {
    archetype: typeof meta.archetype === "string" ? meta.archetype : "Unknown",
    archetype_slug: typeof meta.archetype_slug === "string" ? meta.archetype_slug : "unknown",
    country: typeof meta.country === "string" ? meta.country : "",
    decklist_path: typeof meta.decklist_path === "string" ? meta.decklist_path : "",
    event_tier: meta.event_tier === "irl" ? "irl" : "online",
    organizer: typeof meta.organizer === "string" ? meta.organizer : "",
    placement: typeof meta.placement === "number" ? meta.placement : 0,
    platform: "online",
    player: typeof meta.player === "string" ? meta.player : "Unknown",
    player_count: typeof meta.player_count === "number" ? meta.player_count : 0,
    player_slug: typeof meta.player_slug === "string" ? meta.player_slug : "",
    tournament_date: typeof meta.tournament_date === "string" ? meta.tournament_date : new Date().toISOString().slice(0, 10),
    tournament_id: typeof meta.tournament_id === "string" ? meta.tournament_id : unit.id.split(":")[0],
    tournament_name: typeof meta.tournament_name === "string" ? meta.tournament_name : "Unknown",
    tournament_url: typeof meta.tournament_url === "string" ? meta.tournament_url : `${PLAY_BASE}/tournament/${unit.id.split(":")[0]}`,
  };
}

function fallbackMetadata(unitId: string): PlayDecklistMetadata {
  const tournamentId = unitId.split(":")[0];
  return {
    archetype: "Unknown",
    archetype_slug: "unknown",
    country: "",
    decklist_path: "",
    event_tier: "online",
    organizer: "",
    placement: 0,
    platform: "online",
    player: "Unknown",
    player_count: 0,
    player_slug: "",
    tournament_date: new Date().toISOString().slice(0, 10),
    tournament_id: tournamentId,
    tournament_name: "Unknown",
    tournament_url: `${PLAY_BASE}/tournament/${tournamentId}`,
  };
}

function computeCompletedTournamentWatermark(run: IngestRun, succeededIds: readonly string[]): Record<string, unknown> {
  const now = run.completedAt ?? new Date();
  const cutoff = new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const previous = (readWatermark(run).completedTournamentIds ?? []).filter((entry) => entry.date >= cutoff);
  const byId = new Map(previous.map((entry) => [entry.id, entry]));
  const today = now.toISOString().slice(0, 10);
  for (const unitId of succeededIds) {
    const id = unitId.split(":")[0];
    if (id !== "") byId.set(id, { date: today, id });
  }
  return { completedTournamentIds: [...byId.values()], syncedAt: new Date().toISOString() };
}

function titleCaseSlug(slug: string): string {
```

### GREEN
```bash
pnpm --filter @pokedojo/ingest test -- limitless-play-decklist-source
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/sources/limitless-play-decklist-source.ts apps/ingest/src/sources/limitless-play-decklist-source.test.ts && git commit -m "feat(ingest): write Limitless Play decklists" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 12: Registering the source and scheduler
**Files:** `apps/ingest/src/main.ts`, `infra/ingest.ts`

### Edit 12.1: Add source import
**File:** `apps/ingest/src/main.ts`
old_str:
```ts
import { makeLimitlessDecklistSource } from "./sources/limitless-decklist-source.js";
import { makeLimitlessMatchupSource } from "./sources/limitless-matchup-source.js";
```
new_str:
```ts
import { makeLimitlessDecklistSource } from "./sources/limitless-decklist-source.js";
import { makeLimitlessMatchupSource } from "./sources/limitless-matchup-source.js";
import { makeLimitlessPlayDecklistSource } from "./sources/limitless-play-decklist-source.js";
```

### Edit 12.2: Register source
**File:** `apps/ingest/src/main.ts`
old_str:
```ts
      "limitless-matchups": makeLimitlessMatchupSource({ bqIngest: withDisplayName(bqIngest, "Limitless TCG") }),
```
new_str:
```ts
      "limitless-matchups": makeLimitlessMatchupSource({ bqIngest: withDisplayName(bqIngest, "Limitless TCG") }),
      "limitless-play-decklists": makeLimitlessPlayDecklistSource({ bqIngest: withDisplayName(bqIngest, "Limitless Play") }),
```

### Edit 12.3: Add scheduler job after official decklist job
**File:** `infra/ingest.ts`
old_str:
```ts
    new gcp.cloudscheduler.Job("youtube-vods-daily", {
```
new_str:
```ts
    new gcp.cloudscheduler.Job("play-decklist-sync-daily", {
        name: "pokedojo-play-decklist-sync-daily",
        description: "Daily Limitless Play deck list sync — discovers completed online and community IRL decklists",
        schedule: "0 8 * * *", // 8:00am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "limitless-play-decklists", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });

    new gcp.cloudscheduler.Job("youtube-vods-daily", {
```

### Test
```bash
pnpm --filter @pokedojo/ingest typecheck && pnpm --filter infra typecheck
# Expected: PASS.
```

### Commit
```bash
git add apps/ingest/src/main.ts infra/ingest.ts && git commit -m "feat(ingest): schedule Limitless Play decklists" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 13: Showing sample size in the web UI
**Files:** `apps/web/app/features/workshop/ArchetypeSelect.tsx`, `apps/web/app/features/deck-audit/audit-program.ts`, `apps/web/app/features/deck-audit/audit-program.test.ts`, `apps/web/app/routes/toolbelt.deck-audit.tsx`

### Edit 13.1: Add audit sample RED test
**File:** `apps/web/app/features/deck-audit/audit-program.test.ts`
old_str:
```ts
  it("matches the deck against archetype profiles", async () => {
    const { result } = await runAudit(decklistWithoutEnergy);

    expect(result.archetypeOverlay).toMatchObject({ archetype: "Dragapult ex", confidence: "exact" });
  });
```
new_str:
```ts
  it("matches the deck against archetype profiles", async () => {
    const { result } = await runAudit(decklistWithoutEnergy);

    expect(result.archetypeOverlay).toMatchObject({ archetype: "Dragapult ex", confidence: "exact" });
  });

  it("returns archetype sample size when profile has one", async () => {
    const { result } = await runAudit(decklistWithoutEnergy);

    expect(result.archetypeOverlay).toMatchObject({ sampleSize: 18 });
  });
```

### Edit 13.2: Add sample size to test profile
**File:** `apps/web/app/features/deck-audit/audit-program.test.ts`
old_str:
```ts
  parentArchetype: "Dragapult",
  signatureCards: ["Dragapult ex"],
```
new_str:
```ts
  parentArchetype: "Dragapult",
  sampleSize: 18,
  signatureCards: ["Dragapult ex"],
```

### RED
```bash
pnpm --filter web test -- audit-program
# Expected: FAIL because auditDeck does not return sampleSize in the overlay.
```

### Edit 13.3: Add sampleSize to DeckIdentityResult overlay type
**File:** `packages/logic/src/deck-audit/types.ts`
old_str:
```ts
    readonly confidence: "exact" | "partial";
    readonly radar: readonly RadarScore[];
```
new_str:
```ts
    readonly confidence: "exact" | "partial";
    readonly radar: readonly RadarScore[];
    readonly sampleSize?: number;
```

### Edit 13.4: Propagate sampleSize in audit program
**File:** `apps/web/app/features/deck-audit/audit-program.ts`
old_str:
```ts
      archetypeOverlay = {
        archetype: match.profile.variantName,
        confidence,
        radar: overlayRadar,
      };
```
new_str:
```ts
      archetypeOverlay = {
        archetype: match.profile.variantName,
        confidence,
        radar: overlayRadar,
        sampleSize: match.profile.sampleSize,
      };
```

### Edit 13.5: Import Badge in deck audit route
**File:** `apps/web/app/routes/toolbelt.deck-audit.tsx`
old_str:
```ts
import { Button, Callout, Field, RadarChart, Textarea } from "@pokedojo/ui";
```
new_str:
```ts
import { Badge, Button, Callout, Field, RadarChart, Textarea } from "@pokedojo/ui";
```

### Edit 13.6: Show sample size and thin sample badge in results
**File:** `apps/web/app/routes/toolbelt.deck-audit.tsx`
old_str:
```tsx
          <p className="text-xs text-content-subtle mt-1">
            Confidence: {result.archetypeOverlay.confidence}
          </p>
```
new_str:
```tsx
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-content-subtle">
            <span>Confidence: {result.archetypeOverlay.confidence}</span>
            {result.archetypeOverlay.sampleSize !== undefined && (
              <span>based on {result.archetypeOverlay.sampleSize} lists</span>
            )}
            {result.archetypeOverlay.sampleSize !== undefined && result.archetypeOverlay.sampleSize < 25 && (
              <Badge variant="caution">thin sample</Badge>
            )}
          </div>
```

### Edit 13.7: Import Badge in ArchetypeSelect
**File:** `apps/web/app/features/workshop/ArchetypeSelect.tsx`
old_str:
```ts
import { Button, Input } from "@pokedojo/ui";
```
new_str:
```ts
import { Badge, Button, Input } from "@pokedojo/ui";
```

### Edit 13.8: Add sample text helper to ArchetypeSelect
**File:** `apps/web/app/features/workshop/ArchetypeSelect.tsx`
old_str:
```ts
function displayLabel(profile: ArchetypeProfileDoc | undefined, value: string): string {
  if (value === "") return "Select archetype...";
  if (!profile) return "Unknown";
  return profileLabel(profile);
}
```
new_str:
```ts
function displayLabel(profile: ArchetypeProfileDoc | undefined, value: string): string {
  if (value === "") return "Select archetype...";
  if (!profile) return "Unknown";
  return profileLabel(profile);
}

function sampleText(profile: ArchetypeProfileDoc): string | null {
  return profile.sampleSize === undefined ? null : `based on ${String(profile.sampleSize)} lists`;
}
```

### Edit 13.9: Render sample metadata in ArchetypeSelect options
**File:** `apps/web/app/features/workshop/ArchetypeSelect.tsx`
old_str:
```tsx
                  <span>{profileLabel(profile)}</span>
                </li>
```
new_str:
```tsx
                  <span className="flex flex-col gap-1">
                    <span>{profileLabel(profile)}</span>
                    {sampleText(profile) && <span className="text-xs text-content-subtle">{sampleText(profile)}</span>}
                  </span>
                  {profile.sampleSize !== undefined && profile.sampleSize < 25 && (
                    <Badge className="ml-2" variant="caution">thin sample</Badge>
                  )}
                </li>
```

### Edit 13.10: Allow option row content to align with badge
**File:** `apps/web/app/features/workshop/ArchetypeSelect.tsx`
old_str:
```tsx
                  className={`px-3 py-2 text-sm cursor-pointer ${
```
new_str:
```tsx
                  className={`flex items-center justify-between gap-2 px-3 py-2 text-sm cursor-pointer ${
```

### GREEN
```bash
pnpm --filter web test -- audit-program && pnpm --filter web typecheck
# Expected: PASS.
```

### Commit
```bash
git add packages/logic/src/deck-audit/types.ts apps/web/app/features/deck-audit/audit-program.ts apps/web/app/features/deck-audit/audit-program.test.ts apps/web/app/routes/toolbelt.deck-audit.tsx apps/web/app/features/workshop/ArchetypeSelect.tsx && git commit -m "feat(web): show archetype sample size" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 14: Updating the profiler spec doc
**Files:** `docs/specs/archetype-profiler.md`

### Edit 14.1: Update input query docs
**File:** `docs/specs/archetype-profiler.md`
old_str:
```md
source: "limitless"
content_type: "deck_list"
since: formatStart param (or watermark)
```
new_str:
```md
source: "limitless"
content_type: "deck_list"
dedupBySourceItem: true
limit: 50000
useWatermark: false
```

### Edit 14.2: Update pass 1 floor docs
**File:** `docs/specs/archetype-profiler.md`
old_str:
```md
5. Discard archetypes with < 5 total weighted lists (lowered from 15 for variant granularity)
```
new_str:
```md
5. Discard archetypes with < 10 distinct decklists in the format window (`minDistinctLists`)
6. Propagate provenance fields (`event_tier`, `platform`, `player_count`, `tournament_id`, `tournament_url`) for downstream sample reporting
```

### Edit 14.3: Update pass 2 profile shape docs
**File:** `docs/specs/archetype-profiler.md`
old_str:
```md
  signatureCards: string[];
  variableCards: VariableCard[];
  formatWindow: string;       // "2025-10-01/2026-08-11"
  lastUpdated: string;        // ISO timestamp
  totalWeightedLists: number;
}
```
new_str:
```md
  signatureCards: string[];
  variableCards: VariableCard[];
  formatWindow: string;       // "2025-10-01/2026-08-11"
  lastUpdated: string;        // ISO timestamp
  sampleSize: number;         // distinct sourceItemId count
  tierBreakdown: Record<string, number>; // distinct lists by event_tier, null tier counted as official
  totalWeightedLists: number;
}
```

### Edit 14.4: Update watermark docs
**File:** `docs/specs/archetype-profiler.md`
old_str:
```md
Standard transform watermark in `transformer_runs/archetype-profiler`.
Tracks `lastWatermark` = newest `ingested_at` processed.
```
new_str:
```md
The pipeline sets `useWatermark: false` because the sink is full-replace and profiles must be recomputed from the full format window on every run. The input query deduplicates by `source_item_id` so repeated raw rows do not inflate profile counts.
```

### Edit 14.5: Update params table row
**File:** `docs/specs/archetype-profiler.md`
old_str:
```md
| `minWeightedLists` | number | `20` | Minimum weighted lists for archetype to qualify |
```
new_str:
```md
| `minDistinctLists` | number | `10` | Minimum distinct decklists for archetype and variant groups to qualify |
```

### Test
```bash
pnpm --filter @pokedojo/ingest test -- params pass-filter-weight pass-group-variant pipeline && pnpm --filter @pokedojo/types test -- archetype-profile && pnpm --filter @pokedojo/db test -- archetype-profiles-firestore && pnpm --filter web test -- audit-program
# Expected: PASS.
```

### Commit
```bash
git add docs/specs/archetype-profiler.md && git commit -m "docs(archetype-profiler): document full-window samples" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## ✅ Task 15: Fixing Limitless meta format detection (amendment)

`meta_snapshot.format` has been `""` since 2026-08-05 because Limitless moved the label into
`<li data-key="format" data-value="TEF-PBL">`. `parseFormatFromPage` now reads the chip's
`data-value` first, then falls back to `Format:` (with optional closing tag) for legacy markup.
Verified against live `/decks` HTML → `TEF-PBL`. Tests in `meta-scraper.test.ts`.

## ✅ Task 16: Deriving the profiler window from rotation dates (amendment)

Dry run showed Gardevoir/Charizard/Gholdengo leaking in: `deriveFormatStart` used set *release*
dates (TEF = 2024-03-22) and the scheduler posts `{}` so the window defaulted to 2025-09-01.
Replaced with `FORMAT_ROTATIONS = { SVI: 2025-04-11, TEF: 2026-04-10 }` and
`resolveFormatWindow`: explicit `formatStart` → rotation for `format`'s oldest set → most recent
rotation ≤ today (if ≤400 days old) → rolling `windowDays` (90) + `Effect.logWarning`.
`formatStart` schema default removed. Dry run against prod BQ: 30 profiles, all post-rotation.

## ✅ Task 17: Code-review fixes (amendment)

Fresh-reviewer verdict on the branch, all applied:
- **Critical** — online watermark marked a tournament complete on any succeeded list, permanently
  skipping failed ones. Now requires every `run.metadata.discoveredIds` entry for the tournament to
  be in `succeededIds`; incomplete tournaments are re-discovered next run.
- **Important** — online `work` accepted partial parses; now fails unless total is exactly 60 cards.
- **Important** — rotation dates cited (Limitless format labels flip SVI→TEF between 2026-04-04 and
  2026-04-25).
- **Minor** — official source `loadItems` → `mergeItems` so re-crawls upsert instead of append.

