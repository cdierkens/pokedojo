# Archetype Variant Simplification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace co-occurrence clustering + LLM archetype profiler with direct variant-level aggregation from Limitless labels, remove all `TEF-POR` hardcodes, add variant scraping to meta source.

**Architecture:** Meta scraper fetches `?variants=true&show=100`, auto-detects format from page HTML. Profiler drops cluster+LLM passes, new pass-group-variant groups decklists by `variantName`, computes core/sig/variable cards. All `TEF-POR` refs removed. Profiles simplified to drop `clusters` array, add `variantName`/`parentArchetype`.

**Tech Stack:** Effect 3.21.2, TypeScript 5.9.3, cheerio, Firebase Admin, React Router v7

---

### Task 1: Meta scraper — URL + format auto-detection

**Files:**
- Modify: `apps/ingest/src/limitless/meta-scraper.ts`

- [ ] **Step 1: Update URL construction and add format extraction**

In `meta-scraper.ts`, replace the `BASE_URL`, `DEFAULT_FORMAT`, and `fetchMetaSnapshot` function:

```typescript
const BASE_URL = "https://limitlesstcg.com/decks?variants=true&show=100";
const USER_AGENT = "PokeDojo/1.0 (ingest; github.com/cdierkens/pokedojo)";
```

Remove `DEFAULT_FORMAT`. Remove `format` from `FetchMetaOptions`:

```typescript
export interface FetchMetaOptions {
  readonly timeoutMs?: number;
}
```

Update `fetchMetaSnapshot`:

```typescript
export const fetchMetaSnapshot = (
  options?: FetchMetaOptions,
): Effect.Effect<
  { readonly decks: readonly MetaDeck[]; readonly detectedFormat: string },
  LimitlessMetaFetchError | LimitlessMetaParseError
> => {
  const timeoutMs = options?.timeoutMs ?? 15_000;

  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      catch: (err) =>
        new LimitlessMetaFetchError({
          message: `Failed to fetch ${BASE_URL}: ${err instanceof Error ? err.message : String(err)}`,
          statusCode: 0,
        }),
      try: () =>
        fetch(BASE_URL, {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(timeoutMs),
        }),
    });

    if (!response.ok) {
      return yield* Effect.fail(
        new LimitlessMetaFetchError({
          message: `HTTP ${response.status} from ${BASE_URL}`,
          statusCode: response.status,
        }),
      );
    }

    const html = yield* Effect.tryPromise({
      catch: (err) =>
        new LimitlessMetaFetchError({
          message: `Failed to read response body: ${err instanceof Error ? err.message : String(err)}`,
          statusCode: response.status,
        }),
      try: () => response.text(),
    });

    const decks = parseMetaTable(html);
    const detectedFormat = parseFormatFromPage(html);
    return { decks, detectedFormat };
  });
};
```

Add `format` to `MetaDeck`:

```typescript
export interface MetaDeck {
  readonly deckId: string;
  readonly name: string;
  readonly points: number;
  readonly pokemonIcons: string[];
  readonly rank: number;
  readonly sharePct: number;
  readonly format: string;
}
```

Add the format parser:

```typescript
function parseFormatFromPage(html: string): string {
  const match = /Format:\s*([A-Z]{3}-[A-Z0-9]+)/.exec(html);
  return match ? match[1] : "unknown";
}
```

Update `parseMetaTable` to accept and pass format to each deck:

```typescript
export function parseMetaTable(html: string, format: string): readonly MetaDeck[] {
  // ... existing parsing ...
  // When creating each MetaDeck, add the format field:
  if (deckId && name) {
    decks.push({ deckId, name, points, pokemonIcons, rank, sharePct, format });
  }
}
```

Actually, consolidate — make both parsers called from `fetchMetaSnapshot`:

```typescript
const decks = parseMetaTable(html, detectedFormat);
```

And update `parseMetaTable` signature:

```typescript
export function parseMetaTable(html: string, format: string): readonly MetaDeck[] {
```

- [ ] **Step 2: Commit**

```bash
git add apps/ingest/src/limitless/meta-scraper.ts
git commit -m "feat(ingest): add variants=true scraping and format auto-detection to meta scraper"
```

---

### Task 2: Meta source — remove FORMAT constant

**Files:**
- Modify: `apps/ingest/src/sources/limitless-meta-source.ts`

- [ ] **Step 1: Remove FORMAT constant and update discover/work**

Remove `const FORMAT = "TEF-POR";`

Update `discover` to handle the new return shape:

```typescript
discover: (_ctx: DiscoverContext<unknown>) =>
  fetchMetaSnapshot().pipe(
    Effect.map(({ decks, detectedFormat }) =>
      decks.map((deck) => ({
        id: deck.deckId,
        metadata: {
          deckId: deck.deckId,
          format: detectedFormat,
          name: deck.name,
          points: deck.points,
          pokemonIcons: deck.pokemonIcons,
          rank: deck.rank,
          sharePct: deck.sharePct,
        },
      })),
    ),
    Effect.mapError(
      (cause) =>
        new DiscoverError({
          cause,
          message: `Failed to discover Limitless meta: ${cause.message}`,
          source: "limitless-meta",
        }),
    ),
  ),
```

Update `getDiscoveryMetadata`:

```typescript
getDiscoveryMetadata: () => ({ format: "auto-detect" }),
```

Update `work` to use `detectedFormat` from metadata instead of `FORMAT`:

```typescript
const format = typeof meta.format === "string" ? meta.format : "unknown";
// ... in rowMetadata:
const rowMetadata = {
  deck_id: deckId,
  format,
  points,
  pokemon_icons: pokemonIcons,
  rank,
  share_pct: sharePct,
};
```

- [ ] **Step 2: Commit**

```bash
git add apps/ingest/src/sources/limitless-meta-source.ts
git commit -m "feat(ingest): remove hardcoded FORMAT constant from meta source"
```

---

### Task 3: Meta scraper + meta source tests update

**Files:**
- Modify: `apps/ingest/src/limitless/meta-scraper.test.ts`
- Modify: `apps/ingest/src/sources/limitless-meta-source.test.ts`

- [ ] **Step 1: Update meta-scraper test HTML fixtures and assertions**

In `meta-scraper.test.ts`, update `SAMPLE_TABLE_HTML` to use `format` parameter in `parseMetaTable` calls:

```typescript
const FORMAT = "TEF-CRI";

const result = parseMetaTable(SAMPLE_TABLE_HTML, FORMAT);

expect(result[0]).toEqual({
  deckId: "284",
  format: FORMAT,
  name: "Dragapult ex",
  points: 3249,
  pokemonIcons: ["dragapult"],
  rank: 1,
  sharePct: 42.74,
});
```

Update all `parseMetaTable` calls to pass `FORMAT` as second argument.

- [ ] **Step 2: Update meta-source test format assertions**

In `limitless-meta-source.test.ts`, update the mock to return the new shape:

```typescript
vi.mock("../limitless/meta-scraper.js", () => ({
  fetchMetaSnapshot: () => Effect.succeed({
    decks: mockDecks,
    detectedFormat: "TEF-CRI",
  }),
}));
```

Update format assertions:

```typescript
// Line ~108: update to use detectedFormat from metadata
expect(rows[0].metadata).toMatchObject({ format: "TEF-CRI", ... });

// Line ~146: getDiscoveryMetadata
expect(meta).toEqual({ format: "auto-detect" });
```

- [ ] **Step 3: Run tests to verify**

```bash
pnpm test -- --run apps/ingest/src/limitless/meta-scraper.test.ts apps/ingest/src/sources/limitless-meta-source.test.ts
```

Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add apps/ingest/src/limitless/meta-scraper.test.ts apps/ingest/src/sources/limitless-meta-source.test.ts
git commit -m "test(ingest): update meta scraper and source tests for variant + format changes"
```

---

### Task 4: Matchup source — remove FORMAT_WINDOW

**Files:**
- Modify: `apps/ingest/src/sources/limitless-matchup-source.ts`

- [ ] **Step 1: Remove FORMAT_WINDOW constant**

Delete:
```typescript
const FORMAT_WINDOW = "TEF-POR";
```

Update `getDiscoveryMetadata`:
```typescript
getDiscoveryMetadata: () => ({ format: "auto-detect" }),
```

Update `work` — replace `FORMAT_WINDOW` with `"auto-detect"` in metadata:
```typescript
const rowMetadata = {
  archetype,
  format_window: "auto-detect",
  matches: stats,
  slug: archetype,
};
```

- [ ] **Step 2: Commit**

```bash
git add apps/ingest/src/sources/limitless-matchup-source.ts
git commit -m "fix(ingest): remove hardcoded TEF-POR from matchup source"
```

---

### Task 5: Matchup source + baseline test updates

**Files:**
- Modify: `apps/ingest/src/sources/limitless-matchup-source.test.ts`
- Modify: `apps/ingest/src/transform/matchup-baseline/pass-normalize.test.ts`
- Modify: `packages/logic/src/workshop/matchup-dossier.test.ts`

- [ ] **Step 1: Update format references in all test fixtures**

In `limitless-matchup-source.test.ts` line 79: change `"TEF-POR"` → `"auto-detect"`.

In `pass-normalize.test.ts` lines 28, 49, 57: change `"TEF-POR"` → `"auto-detect"`.

In `matchup-dossier.test.ts` line 36: change `"TEF-POR"` → `"auto-detect"`.

- [ ] **Step 2: Run tests**

```bash
pnpm test -- --run apps/ingest/src/sources/limitless-matchup-source.test.ts apps/ingest/src/transform/matchup-baseline/pass-normalize.test.ts packages/logic/src/workshop/matchup-dossier.test.ts
```

Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add apps/ingest/src/sources/limitless-matchup-source.test.ts apps/ingest/src/transform/matchup-baseline/pass-normalize.test.ts packages/logic/src/workshop/matchup-dossier.test.ts
git commit -m "test: update format fixtures from TEF-POR to auto-detect"
```

---

### Task 6: Profiler types simplification

**Files:**
- Modify: `apps/ingest/src/transform/archetype-profiler/types.ts`

- [ ] **Step 1: Rewrite types.ts with simplified shape**

Replace the entire file with:

```typescript
/**
 * Archetype Profiler pipeline types.
 */

/** Core card — present in >= coreThreshold of weighted decks */
export interface CoreCard {
  readonly name: string;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly avgCopies: number;
  readonly weightedInclusion: number;
}

/** Variable card — present in minInclusion..maxInclusion of weighted decks */
export interface VariableCard {
  readonly name: string;
  readonly inclusion: number;
  readonly avgCopies: number;
}

/** Weighted decklist item — output of pass-filter-weight */
export interface WeightedDecklistItem {
  readonly archetype: string;
  readonly cards: readonly { category: "energy" | "pokemon" | "trainer"; count: number; name: string; number: string; set: string }[];
  readonly placement: number;
  readonly player: string;
  readonly sourceItemId: string;
  readonly tournamentDate: string;
  readonly tournamentName: string;
  readonly weight: number;
}

/** Final archetype profile — output of pass-group-variant */
export interface ArchetypeProfile {
  readonly archetype: string;
  readonly variantName: string;
  readonly parentArchetype: string;
  readonly coreCards: readonly CoreCard[];
  readonly signatureCards: readonly string[];
  readonly variableCards: readonly VariableCard[];
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly totalWeightedLists: number;
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/ingest/src/transform/archetype-profiler/types.ts
git commit -m "refactor(ingest): simplify archetype profiler types, drop cluster/LabeledCluster"
```

---

### Task 7: Profiler params update

**Files:**
- Modify: `apps/ingest/src/transform/archetype-profiler/params.ts`

- [ ] **Step 1: Remove cluster-specific params, lower threshold, add format lookup**

Replace the file:

```typescript
/**
 * Archetype Profiler pipeline params — single source of truth for all defaults.
 */
import * as S from "effect/Schema";

/** Maps a format start-code (first set abbreviation) to its legality start date */
export const FORMAT_SET_STARTS: Record<string, string> = {
  TEF: "2024-03-22",
  TWM: "2024-06-21",
  SFA: "2024-08-02",
  SCR: "2024-09-13",
  SSP: "2024-11-08",
  PRE: "2025-01-17",
  SV5: "2025-03-28",
  CRI: "2025-06-20",
  JTG: "2025-09-12",
  RIV: "2025-12-05",
} as const;

export const ArchetypeProfilerParamsSchema = S.Struct({
  coreThreshold: S.optionalWith(S.Number, { default: () => 0.85 }),
  force: S.optionalWith(S.Boolean, { default: () => false }),
  formatStart: S.optionalWith(S.String, { default: () => "2025-09-01" }),
  halfLife: S.optionalWith(S.Number, { default: () => 60 }),
  minWeightedLists: S.optionalWith(S.Number, { default: () => 5 }),
  since: S.optional(S.String),
});

export type ArchetypeProfilerParams = S.Schema.Type<typeof ArchetypeProfilerParamsSchema>;

export const DEFAULTS = {
  coreThreshold: 0.85,
  formatStart: "2025-09-01",
  halfLife: 60,
  minWeightedLists: 5,
} as const;

export function deriveFormatStart(format: string): string {
  const firstSet = format.split("-")[0];
  if (!firstSet) return DEFAULTS.formatStart;
  return FORMAT_SET_STARTS[firstSet] ?? DEFAULTS.formatStart;
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/ingest/src/transform/archetype-profiler/params.ts
git commit -m "refactor(ingest): update profiler params — remove cluster params, lower thresholds, add format date lookup"
```

---

### Task 8: New pass-group-variant (Pass 2)

**Files:**
- Create: `apps/ingest/src/transform/archetype-profiler/pass-group-variant.ts`

- [ ] **Step 1: Create the new pass**

```typescript
/**
 * Pass 2: Group by variant, compute profile.
 *
 * Groups WeightedDecklistItem[] by variant_name (falls back to archetype),
 * computes core cards, signature cards, and variable cards per archetype.
 * Output: ArchetypeProfile[] → Firestore sink.
 */
import { Effect, Schema } from "effect";

import type { Pass, PassContext } from "../types.js";
import type { ArchetypeProfile, WeightedDecklistItem } from "./types.js";

import { PassExecutionError } from "../errors.js";
import { DEFAULTS } from "./params.js";

const PREFIX_WORDS = new Set([
  "ancient", "basic", "cornerstone", "cynthia's", "future", "hearthflame", "lillie's",
  "marnie's", "mask", "mega", "n's", "raging",
  "rocket's", "teal", "team", "wellspring",
]);

const ProfileCardSchema = Schema.Struct({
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

const ArchetypeProfileSchema = Schema.Struct({
  archetype: Schema.String,
  coreCards: Schema.Array(ProfileCardSchema),
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  parentArchetype: Schema.String,
  signatureCards: Schema.Array(Schema.String),
  totalWeightedLists: Schema.Number,
  variableCards: Schema.Array(VariableCardSchema),
  variantName: Schema.String,
});

function tokenizeArchetypeName(archetype: string): string[] {
  const cleaned = archetype.replace(/\bBox\b/gi, "").trim();
  const words = cleaned.split(/\s+/).filter((w) => w.length > 0);
  const tokens: string[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    tokens.push(`${words[i]} ${words[i + 1]}`);
  }
  for (const word of words) {
    if (!PREFIX_WORDS.has(word.toLowerCase())) {
      tokens.push(word);
    }
  }
  return tokens;
}

function deriveSignatureCards(archetype: string, coreCards: readonly { category: string; name: string }[]): string[] {
  const tokens = tokenizeArchetypeName(archetype);
  const corePokemon = coreCards.filter((c) => c.category === "pokemon");
  return corePokemon
    .filter((pokemon) =>
      tokens.some((token) => pokemon.name.toLowerCase().includes(token.toLowerCase())),
    )
    .map((p) => p.name);
}

function deriveParentArchetype(variantName: string, archetype: string): string {
  const words = variantName.split(/\s+/);
  for (let i = words.length; i > 0; i--) {
    const candidate = words.slice(0, i).join(" ");
    if (archetype.toLowerCase().includes(candidate.toLowerCase())) return candidate;
  }
  return archetype;
}

export const groupVariantPass: Pass<WeightedDecklistItem, ArchetypeProfile> = {
  execute: (input: readonly WeightedDecklistItem[], ctx: PassContext) =>
    Effect.gen(function* () {
      const coreThreshold = typeof ctx.params.coreThreshold === "number" ? ctx.params.coreThreshold : DEFAULTS.coreThreshold;
      const minWeightedLists = typeof ctx.params.minWeightedLists === "number" ? ctx.params.minWeightedLists : DEFAULTS.minWeightedLists;
      const now = new Date().toISOString();

      const groups = new Map<string, { items: WeightedDecklistItem[]; archetype: string }>();
      for (const item of input) {
        const key = item.archetype.toLowerCase().replace(/\s+/g, "-");
        const existing = groups.get(key);
        if (existing) {
          existing.items.push(item);
        } else {
          groups.set(key, { items: [item], archetype: item.archetype });
        }
      }

      yield* Effect.logInfo(`Group-variant: processing ${groups.size} archetypes`);

      const profiles: ArchetypeProfile[] = [];
      for (const [key, { items, archetype }] of groups) {
        const totalWeightedLists = items.reduce((sum, i) => sum + i.weight, 0);
        if (totalWeightedLists < minWeightedLists) {
          yield* Effect.logDebug(
            `Dropping "${archetype}": totalWeightedLists=${totalWeightedLists.toFixed(1)} < ${minWeightedLists}`,
          );
          continue;
        }

        // Compute card presence per name
        const cardStats = new Map<string, { weightedPresence: number; totalCopies: number; deckCount: number; category: string }>();
        for (const item of items) {
          for (const card of item.cards) {
            const existing = cardStats.get(card.name);
            if (existing) {
              existing.weightedPresence += item.weight;
              existing.totalCopies += card.count;
              existing.deckCount += 1;
            } else {
              cardStats.set(card.name, {
                category: card.category,
                deckCount: 1,
                totalCopies: card.count,
                weightedPresence: item.weight,
              });
            }
          }
        }

        const coreCards = Array.from(cardStats.entries())
          .map(([name, stats]) => ({
            avgCopies: stats.totalCopies / stats.deckCount,
            category: stats.category as "energy" | "pokemon" | "trainer",
            name,
            weightedInclusion: stats.weightedPresence / totalWeightedLists,
          }))
          .filter((c) => c.weightedInclusion >= coreThreshold)
          .sort((a, b) => b.weightedInclusion - a.weightedInclusion);

        const variableCards = Array.from(cardStats.entries())
          .filter(([, stats]) => {
            const inclusion = stats.weightedPresence / totalWeightedLists;
            return inclusion >= 0.10 && inclusion < coreThreshold;
          })
          .map(([name, stats]) => ({
            avgCopies: stats.totalCopies / stats.deckCount,
            inclusion: stats.weightedPresence / totalWeightedLists,
            name,
          }))
          .sort((a, b) => b.inclusion - a.inclusion);

        const signatureCards = deriveSignatureCards(archetype, coreCards);
        const parentArchetype = deriveParentArchetype(archetype, archetype);
        const formatWindow =
          items.length > 0
            ? `${items.reduce((min, i) => (i.tournamentDate < min ? i.tournamentDate : min), items[0].tournamentDate)}/${now.slice(0, 10)}`
            : `unknown/${now.slice(0, 10)}`;

        profiles.push({
          archetype,
          coreCards,
          formatWindow,
          lastUpdated: now,
          parentArchetype,
          signatureCards,
          totalWeightedLists,
          variableCards,
          variantName: archetype,
        });
      }

      yield* Effect.logInfo(`Group-variant complete: ${profiles.length} archetype profiles`);

      return profiles;
    }).pipe(
      Effect.mapError((cause) =>
        new PassExecutionError({
          cause,
          message: `Group-variant pass failed: ${String(cause)}`,
          pass: "group-variant",
        }),
      ),
    ),

  name: "group-variant",
  outputSchema: ArchetypeProfileSchema,
};
```

- [ ] **Step 2: Commit**

```bash
git add apps/ingest/src/transform/archetype-profiler/pass-group-variant.ts
git commit -m "feat(ingest): add group-variant pass replacing cluster + LLM labeling"
```

---

### Task 9: pass-group-variant tests

**Files:**
- Create: `apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts`

- [ ] **Step 1: Write tests**

```typescript
import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";

import { DEFAULTS } from "./params.js";
import { groupVariantPass } from "./pass-group-variant.js";
import type { WeightedDecklistItem } from "./types.js";

const makeItem = (overrides: Partial<WeightedDecklistItem> = {}): WeightedDecklistItem => ({
  archetype: "Dragapult Dusknoir",
  cards: [
    { category: "pokemon", count: 4, name: "Dragapult", number: "1", set: "TEF" },
    { category: "pokemon", count: 2, name: "Dusknoir", number: "2", set: "TEF" },
    { category: "trainer", count: 4, name: "Rare Candy", number: "3", set: "TEF" },
    { category: "energy", count: 10, name: "Psychic Energy", number: "4", set: "TEF" },
  ],
  placement: 1,
  player: "Test",
  sourceItemId: "1",
  tournamentDate: "2025-10-01",
  tournamentName: "Test Regional",
  weight: 1.0,
  ...overrides,
});

describe("groupVariantPass", () => {
  it("groups a single archetype into a profile", async () => {
    const items = [makeItem(), makeItem({ sourceItemId: "2", placement: 2 })];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { params: { minWeightedLists: 1 }, runId: "test", outputDir: "/tmp" }),
    );

    expect(result).toHaveLength(1);
    expect(result[0].archetype).toBe("Dragapult Dusknoir");
    expect(result[0].variantName).toBe("Dragapult Dusknoir");
    expect(result[0].parentArchetype).toBe("Dragapult Dusknoir");
    expect(result[0].totalWeightedLists).toBe(2);
  });

  it("computes core cards at >= 85% inclusion", async () => {
    const items = [makeItem(), makeItem({ sourceItemId: "2" })];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { params: { minWeightedLists: 1 }, runId: "test", outputDir: "/tmp" }),
    );

    const coreNames = result[0].coreCards.map((c) => c.name);
    expect(coreNames).toContain("Dragapult");
    expect(coreNames).toContain("Dusknoir");
    expect(coreNames).toContain("Rare Candy");
    expect(coreNames).toContain("Psychic Energy");
  });

  it("drops archetypes below minWeightedLists", async () => {
    const items = [makeItem()];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { params: { minWeightedLists: 5 }, runId: "test", outputDir: "/tmp" }),
    );

    expect(result).toHaveLength(0);
  });

  it("handles multiple archetypes", async () => {
    const items = [
      makeItem(),
      makeItem({ archetype: "Raging Bolt Ogerpon", sourceItemId: "3" }),
    ];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { params: { minWeightedLists: 1 }, runId: "test", outputDir: "/tmp" }),
    );

    expect(result).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run tests**

```bash
pnpm test -- --run apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts
```

Expected: 4 tests PASS

- [ ] **Step 3: Commit**

```bash
git add apps/ingest/src/transform/archetype-profiler/pass-group-variant.test.ts
git commit -m "test(ingest): add unit tests for group-variant pass"
```

---

### Task 10: Pipeline update

**Files:**
- Modify: `apps/ingest/src/transform/archetype-profiler/pipeline.ts`

- [ ] **Step 1: Update imports and pass array**

Replace the file:

```typescript
/**
 * Archetype Profiler pipeline definition.
 *
 * Input: deck_list items from Limitless (BQ)
 * Passes: filter-weight → group-variant
 * Output: ArchetypeProfile[] → Firestore `archetype_profiles` collection
 */
import type { Pipeline, PipelineSink } from "../types.js";

import { filterWeightPass } from "./pass-filter-weight.js";
import { groupVariantPass } from "./pass-group-variant.js";
import { createArchetypeProfilerSink } from "./sink.js";

export function makeArchetypeProfilerPipeline(sink?: PipelineSink): Pipeline {
  return {
    description: "Compute archetype profiles from tournament decklists grouped by variant",
    inputQuery: (params) => ({
      contentType: "deck_list",
      limit: typeof params.limit === "number" ? params.limit : 10000,
      since: typeof params.since === "string" ? params.since : undefined,
      source: "limitless",
    }),
    name: "archetype-profiler",
    passes: [filterWeightPass, groupVariantPass],
    schedule: "0 6 * * 0",
    sink,
  };
}

export const archetypeProfilerPipeline: Pipeline = makeArchetypeProfilerPipeline();

export function createArchetypeProfilerPipelineWithSink(db: FirebaseFirestore.Firestore): Pipeline {
  return makeArchetypeProfilerPipeline(createArchetypeProfilerSink(db));
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/ingest/src/transform/archetype-profiler/pipeline.ts
git commit -m "refactor(ingest): update profiler pipeline — 2 passes, group-variant replaces cluster+LLM"
```

---

### Task 11: pass-filter-weight formatStart update

**Files:**
- Modify: `apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts`

- [ ] **Step 1: Add formatStart derivation from detected format**

In `pass-filter-weight.ts`, update the `execute` function to use `deriveFormatStart`:

Add import:
```typescript
import { DEFAULTS, deriveFormatStart } from "./params.js";
```

In the `execute` body, replace formatStart handling:

Before (line 63-66):
```typescript
const params = ctx.params;
const halfLife = typeof params.halfLife === "number" ? params.halfLife : DEFAULTS.halfLife;
const minWeightedLists = typeof params.minWeightedLists === "number" ? params.minWeightedLists : DEFAULTS.minWeightedLists;
const formatStart = typeof params.formatStart === "string" ? params.formatStart : DEFAULTS.formatStart;
```

After:
```typescript
const params = ctx.params;
const halfLife = typeof params.halfLife === "number" ? params.halfLife : DEFAULTS.halfLife;
const minWeightedLists = typeof params.minWeightedLists === "number" ? params.minWeightedLists : DEFAULTS.minWeightedLists;
const rawFormatStart = typeof params.formatStart === "string" ? params.formatStart : DEFAULTS.formatStart;
const formatStart = rawFormatStart === DEFAULTS.formatStart && typeof params.format === "string"
  ? deriveFormatStart(params.format)
  : rawFormatStart;
```

- [ ] **Step 2: Run existing tests**

```bash
pnpm test -- --run apps/ingest/src/transform/archetype-profiler/pass-filter-weight.test.ts
```

Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add apps/ingest/src/transform/archetype-profiler/pass-filter-weight.ts
git commit -m "feat(ingest): add formatStart derivation from detected format in filter-weight pass"
```

---

### Task 12: DB validation schema update

**Files:**
- Modify: `packages/db/src/queries/archetype-profiles-firestore.ts`

- [ ] **Step 1: Update schema to match new profile shape**

Replace the file:

```typescript
import { Effect, Layer, Schema } from "effect";

import type { ArchetypeProfileDoc } from "./archetype-profiles.js";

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
  parentArchetype: Schema.String,
  signatureCards: Schema.Array(Schema.String),
  totalWeightedLists: Schema.Number,
  variableCards: Schema.Array(VariableCardSchema),
  variantName: Schema.String,
});

const decodeProfile = Schema.decodeUnknownEither(ArchetypeProfileDocSchema, { onExcessProperty: "ignore" });

export const makeArchetypeProfileQueries = (db: FirebaseFirestore.Firestore): ArchetypeProfileQueries => ({
  listAll: () =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("archetypeProfiles.listAll", err),
      try: async () => {
        const snapshot = await db.collection(COLLECTION).get();
        const profiles: ArchetypeProfileDoc[] = [];

        for (const doc of snapshot.docs) {
          const result = decodeProfile(doc.data());
          if (result._tag === "Right") {
            profiles.push(result.right);
          }
        }

        return profiles;
      },
    }),
});

export const ArchetypeProfileQueriesLive = Layer.effect(
  ArchetypeProfileQueries,
  Effect.map(FirestoreClient, ({ db }) => makeArchetypeProfileQueries(db)),
);

export const ArchetypeProfileQueriesLayer = Layer.provide(
  ArchetypeProfileQueriesLive,
  FirestoreClientLive,
);
```

- [ ] **Step 2: Update DB interface type**

Modify: `packages/db/src/queries/archetype-profiles.ts`

Replace the `ArchetypeProfileDoc` interface:

```typescript
export interface ArchetypeProfileDoc {
  readonly archetype: string;
  readonly variantName: string;
  readonly parentArchetype: string;
  readonly coreCards: readonly CoreCard[];
  readonly signatureCards: readonly string[];
  readonly variableCards: readonly VariableCard[];
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly totalWeightedLists: number;
}

export interface CoreCard {
  readonly name: string;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly avgCopies: number;
  readonly weightedInclusion: number;
}

export interface VariableCard {
  readonly name: string;
  readonly inclusion: number;
  readonly avgCopies: number;
}
```

- [ ] **Step 3: Commit**

```bash
git add packages/db/src/queries/archetype-profiles-firestore.ts packages/db/src/queries/archetype-profiles.ts
git commit -m "refactor(db): simplify archetype profile schema — drop clusters, add variantName/parentArchetype"
```

---

### Task 13: Logic types update

**Files:**
- Modify: `packages/logic/src/deck-audit/types.ts`

- [ ] **Step 1: Remove cluster types, add variant fields**

In `types.ts`, remove the `LabeledCluster`, `CardCluster`, `ClusterCard` interfaces.

Remove `clusters` from `ArchetypeProfile`, add `variantName` and `parentArchetype`:

```typescript
export interface ArchetypeProfile {
  readonly archetype: string;
  readonly variantName: string;
  readonly parentArchetype: string;
  readonly coreCards: readonly CoreCard[];
  readonly signatureCards: readonly string[];
  readonly variableCards: readonly VariableCard[];
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly totalWeightedLists: number;
}
```

Remove `ClusterAnalysis` and `ClusterStatus` interfaces.

`ArchetypeMatch` stays lean — just profile + score:

```typescript
export interface ArchetypeMatch {
  readonly profile: ArchetypeProfile;
  readonly matchScore: number;
}
```

Note: `unusualCards`, `orphans`, and `missingCore` live on `DeckAuditResult` (output of `auditDeck`), not on `ArchetypeMatch`.

- [ ] **Step 2: Update index exports**

Modify: `packages/logic/src/deck-audit/index.ts`

Remove re-exports of `LabeledCluster`, `CardCluster`, `ClusterCard`, `ClusterAnalysis`, `ClusterStatus`.

- [ ] **Step 3: Commit**

```bash
git add packages/logic/src/deck-audit/types.ts packages/logic/src/deck-audit/index.ts
git commit -m "refactor(logic): simplify deck-audit types — drop cluster types, add variantName/parentArchetype"
```

---

### Task 14: matchArchetype — add weighted overlap tiebreaker

**Files:**
- Modify: `packages/logic/src/deck-audit/matcher.ts`

- [ ] **Step 1: Update matchArchetype with weighted overlap tiebreaker**

Replace the tiebreaking section (lines 56-72) with:

```typescript
// Tiebreaker: highest weighted core card overlap
// When multiple profiles match (all sigs present), prefer the one
// whose core cards are most represented in the decklist
const bestProfile = matches.reduce((best, current) => {
  if (best === null) return current;

  const deckCardNames = new Set(decklist.cards.map((c) => c.name));
  const bestOverlap = best.profile.coreCards.reduce(
    (sum, cc) => sum + (deckCardNames.has(cc.name) ? cc.weightedInclusion : 0),
    0,
  );
  const currentOverlap = current.profile.coreCards.reduce(
    (sum, cc) => sum + (deckCardNames.has(cc.name) ? cc.weightedInclusion : 0),
    0,
  );

  if (currentOverlap !== bestOverlap) {
    return currentOverlap > bestOverlap ? current : best;
  }

  // Secondary: prefer more popular profiles
  return current.profile.totalWeightedLists > best.profile.totalWeightedLists ? current : best;
});
```

- [ ] **Step 2: Commit**

```bash
git add packages/logic/src/deck-audit/matcher.ts
git commit -m "feat(logic): add weighted core card overlap tiebreaker to archetype matching"
```

---

### Task 15: auditDeck — drop cluster analysis

**Files:**
- Modify: `packages/logic/src/deck-audit/auditor.ts`

- [ ] **Step 1: Rewrite auditor to drop cluster analysis**

Replace the `auditDeck` function:

```typescript
export function auditDeck(
  decklist: ParsedDecklist,
  match: ArchetypeMatch,
): DeckAuditResult {
  const profile = match.profile;
  const deckCardNames = new Set(decklist.cards.map((c) => c.name));
  const profileCardNames = new Set([
    ...profile.coreCards.map((c) => c.name),
    ...profile.variableCards.map((c) => c.name),
  ]);

  const missingCore = profile.coreCards
    .filter((c) => !deckCardNames.has(c.name))
    .map((c) => c.name);

  const unusualCards = decklist.cards
    .filter((c) => !profileCardNames.has(c.name))
    .filter((c) => c.category !== "energy" || !isBasicEnergy(c.name))
    .map((c) => c.name);

  const orphans = detectOrphans(decklist, profile);

  return {
    archetypeName: profile.variantName,
    matchScore: match.matchScore,
    missingCore,
    unusualCards,
    orphans,
  };
}

function isBasicEnergy(name: string): boolean {
  const basicEnergies = [
    "Grass Energy", "Fire Energy", "Water Energy",
    "Lightning Energy", "Psychic Energy", "Fighting Energy",
    "Darkness Energy", "Metal Energy", "Fairy Energy",
  ];
  return basicEnergies.some((e) => name.startsWith(e));
}
```

Update the `DeckAuditResult` type in `types.ts`:

```typescript
export interface DeckAuditResult {
  readonly archetypeName: string;
  readonly matchScore: number;
  readonly missingCore: readonly string[];
  readonly unusualCards: readonly string[];
  readonly orphans: readonly OrphanCard[];
}
```

Remove the `clusters` import and any cluster-related types from the return.

- [ ] **Step 2: Commit**

```bash
git add packages/logic/src/deck-audit/auditor.ts packages/logic/src/deck-audit/types.ts
git commit -m "refactor(logic): drop cluster analysis from deck audit, simplify to core/unusual/orphan cards"
```

---

### Task 16: detectOrphans — rewrite to use coreCards

**Files:**
- Modify: `packages/logic/src/deck-audit/orphans.ts`

- [ ] **Step 1: Rewrite to use coreCards instead of clusters**

Replace the file:

```typescript
import type { ParsedDecklist } from "./types.js";
import type { ArchetypeProfile, CoreCard } from "./types.js";

const KEY_PARTNER_THRESHOLD = 0.7;

export function detectOrphans(
  decklist: ParsedDecklist,
  profile: ArchetypeProfile,
): readonly { name: string; reason: string }[] {
  const deckPokemon = decklist.cards.filter((c) => c.category === "pokemon" || c.name.includes("Pokemon"));
  const corePokemon = profile.coreCards
    .filter((c: CoreCard) => c.category === "pokemon" && c.weightedInclusion >= KEY_PARTNER_THRESHOLD)
    .map((c: CoreCard) => c.name);

  return deckPokemon
    .filter((card) => !corePokemon.includes(card.name))
    .map((card) => ({
      name: card.name,
      reason: `${card.name} does not appear in ${profile.variantName}'s core cards`,
    }));
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/logic/src/deck-audit/orphans.ts
git commit -m "refactor(logic): rewrite orphan detection to use coreCards instead of clusters"
```

---

### Task 17: detectOpponentArchetype — lower threshold

**Files:**
- Modify: `packages/logic/src/game-log/detect-archetype.ts`

- [ ] **Step 1: Lower CONFIDENCE_THRESHOLD**

Change:
```typescript
const CONFIDENCE_THRESHOLD = 0.3;
```

- [ ] **Step 2: Commit**

```bash
git add packages/logic/src/game-log/detect-archetype.ts
git commit -m "fix(logic): lower archetype detection threshold to 0.3 for variant profiles"
```

---

### Task 18: Logic tests update

**Files:**
- Modify: `packages/logic/src/deck-audit/matcher.test.ts`
- Modify: `packages/logic/src/deck-audit/auditor.test.ts`
- Modify: `packages/logic/src/game-log/detect-archetype.test.ts`

- [ ] **Step 1: Update matcher.test.ts — add variantName/parentArchetype to makeProfile**

Update `makeProfile` to include new fields:

```typescript
function makeProfile(overrides: Partial<ArchetypeProfile> = {}): ArchetypeProfile {
  return {
    archetype: "Dragapult Dusknoir",
    variantName: "Dragapult Dusknoir",
    parentArchetype: "Dragapult ex",
    coreCards: [...],
    signatureCards: [...],
    variableCards: [...],
    formatWindow: "2025/TEF-CRI",
    lastUpdated: "2025-01-01",
    totalWeightedLists: 100,
    ...overrides,
  };
}
```

- [ ] **Step 2: Update auditor.test.ts — remove cluster assertions**

Remove any test assertions that check `clusters` or `ClusterAnalysis`. Update test fixtures to use new profile shape. Update `testProfile` to include `variantName` and `parentArchetype`.

- [ ] **Step 3: Update detect-archetype.test.ts — update threshold in assertions**

Change any assertions that check detection at 0.5 threshold to use 0.3.

- [ ] **Step 4: Run all logic tests**

```bash
pnpm test -- --run packages/logic/
```

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/logic/src/deck-audit/matcher.test.ts packages/logic/src/deck-audit/auditor.test.ts packages/logic/src/game-log/detect-archetype.test.ts
git commit -m "test(logic): update tests for simplified archetype types and lower thresholds"
```

---

### Task 19: File deletion

**Files:**
- Delete: `apps/ingest/src/transform/archetype-profiler/pass-cluster.ts`
- Delete: `apps/ingest/src/transform/archetype-profiler/pass-llm-label.ts`
- Delete: `apps/ingest/src/transform/archetype-profiler/cluster.ts`
- Delete: `apps/ingest/src/transform/archetype-profiler/lift.ts`

- [ ] **Step 1: Delete the files**

```bash
git rm apps/ingest/src/transform/archetype-profiler/pass-cluster.ts
git rm apps/ingest/src/transform/archetype-profiler/pass-llm-label.ts
git rm apps/ingest/src/transform/archetype-profiler/cluster.ts
git rm apps/ingest/src/transform/archetype-profiler/lift.ts
```

- [ ] **Step 2: Remove orphaned tests (if any)**

Check if there are test files for these:
```bash
ls apps/ingest/src/transform/archetype-profiler/pass-cluster.test.ts 2>/dev/null
ls apps/ingest/src/transform/archetype-profiler/lift.test.ts 2>/dev/null
```

If any exist, run:
```bash
git rm apps/ingest/src/transform/archetype-profiler/pass-cluster.test.ts
git rm apps/ingest/src/transform/archetype-profiler/lift.test.ts
```

- [ ] **Step 3: Commit**

```bash
git commit -m "chore(ingest): delete cluster, llm-label, cluster, and lift files"
```

---

### Task 20: Sink assertion update

**Files:**
- Modify: `apps/ingest/src/transform/archetype-profiler/sink.ts`

- [ ] **Step 1: Update the type assertion comment**

No code change needed structurally — the sink still writes `ArchetypeProfile[]` to Firestore. But update the eslint-disable comment:

```typescript
// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Pipeline guarantees ArchetypeProfile[] output from group-variant pass
const profiles = outputs as readonly ArchetypeProfile[];
```

- [ ] **Step 2: Commit**

```bash
git add apps/ingest/src/transform/archetype-profiler/sink.ts
git commit -m "chore(ingest): update sink assertion comment for new pass name"
```

---

### Task 21: UI — workshop combobox

**Files:**
- Modify: `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`

- [ ] **Step 1: Add searchable combobox for archetype selection**

Add imports at top:

```typescript
import { useCombobox } from "downshift";
import { useState } from "react";
```

Add a combobox component for archetype selection:

```typescript
function ArchetypeSelect({
  profiles,
  value,
  onChange,
  id,
}: {
  profiles: ArchetypeProfileDoc[];
  value: string;
  onChange: (value: string) => void;
  id: string;
}) {
  const [inputValue, setInputValue] = useState(value);
  const filteredProfiles = inputValue
    ? profiles.filter((p) =>
        p.variantName.toLowerCase().includes(inputValue.toLowerCase()) ||
        p.parentArchetype.toLowerCase().includes(inputValue.toLowerCase()),
      )
    : profiles;

  const { isOpen, getMenuProps, getInputProps, getItemProps, highlightedIndex } = useCombobox({
    items: filteredProfiles,
    inputValue,
    onInputValueChange: ({ inputValue: newValue }) => setInputValue(newValue ?? ""),
    onSelectedItemChange: ({ selectedItem }) => {
      if (selectedItem) {
        onChange(selectedItem.variantName);
        setInputValue(selectedItem.variantName);
      }
    },
    itemToString: (item) => item?.variantName ?? "",
  });

  return (
    <div className="relative">
      <input
        {...getInputProps({
          id,
          className: "w-full px-3 py-2 border border-gray-300 rounded-md",
          placeholder: "Search archetype...",
        })}
      />
      <ul
        {...getMenuProps({
          className: `absolute z-10 w-full bg-white border border-gray-300 rounded-md mt-1 max-h-60 overflow-auto ${isOpen && filteredProfiles.length > 0 ? "" : "hidden"}`,
        })}
      >
        {isOpen &&
          filteredProfiles.map((profile, index) => (
            <li
              key={profile.variantName}
              {...getItemProps({ item: profile, index })}
              className={`px-3 py-2 cursor-pointer ${
                highlightedIndex === index ? "bg-blue-100" : ""
              }`}
            >
              <span className="font-medium">{profile.variantName}</span>
              {profile.parentArchetype !== profile.variantName && (
                <span className="text-gray-500 text-sm ml-2">
                  ({profile.parentArchetype})
                </span>
              )}
            </li>
          ))}
      </ul>
    </div>
  );
}
```

Replace the existing `<select>` in the deck detail form with `<ArchetypeSelect>`, and the opponent per-game dropdown with the same:

```tsx
<ArchetypeSelect
  id="deck-archetype"
  profiles={profiles}
  value={deck.archetype ?? ""}
  onChange={(v) => setDeck({ ...deck, archetype: v })}
/>
```

- [ ] **Step 2: Check if downshift is available**

```bash
grep -r "downshift" apps/web/package.json
```

If not available, install:
```bash
pnpm add downshift --filter web
```

- [ ] **Step 3: Commit**

```bash
git add apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx apps/web/package.json
git commit -m "feat(web): replace archetype select with searchable combobox for 45+ variants"
```

---

### Task 22: UI — deck audit radar simplification

**Files:**
- Modify: `apps/web/app/routes/toolbelt.deck-audit.tsx`

- [ ] **Step 1: Update to use variantName and remove cluster rendering**

In the loader, update the profile mapping — pass the new shape (no changes needed structurally since `ArchetypeProfileQueries.listAll()` returns the new type).

In the component, update coaching to reference `profile.variantName`:

```tsx
// Change:
Archetype: {match.profile.archetype}
// To:
Archetype: {match.profile.variantName}
// and add parent grouping:
Parent: {match.profile.parentArchetype}
```

Remove any cluster overlay rendering (the section that maps over `clusters`). The radar itself uses `coreCards` from `computeOverlay()` — this is unchanged.

- [ ] **Step 2: Commit**

```bash
git add apps/web/app/routes/toolbelt.deck-audit.tsx
git commit -m "refactor(web): update deck audit to use variantName, drop cluster display"
```

---

### Task 23: Infra — Cloud Scheduler for archetype profiler

**Files:**
- Modify: `infra/ingest.ts`

- [ ] **Step 1: Add Cloud Scheduler job**

Add after the existing `limitless-meta-weekly` job:

```typescript
new gcp.cloudscheduler.Job("archetype-profiler-weekly", {
  description: "Weekly archetype profile computation — groups decklists by variant, writes to Firestore archetype_profiles",
  httpTarget: {
    uri: pulumi.interpolate`${dispatcherUrl}`,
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

Note: verify the `dispatcherUrl` variable name in `infra/ingest.ts` — look at how `limitless-meta-weekly` constructs its URI. Use the same pattern.

- [ ] **Step 2: Commit**

```bash
git add infra/ingest.ts
git commit -m "feat(infra): add Cloud Scheduler job for weekly archetype profiler run"
```

---

### Task 24: Docs update

**Files:**
- Modify: `docs/specs/archetype-profiler.md`
- Modify: `CONTEXT.md`

- [ ] **Step 1: Update spec doc**

Update `archetype-profiler.md` to describe the 2-pass pipeline (filter-weight → group-variant). Remove references to clustering, co-occurrence lift, and LLM labeling. Add variant grouping, format auto-detection, and parentArchetype derivation.

- [ ] **Step 2: Update CONTEXT.md**

Update the archetype profile definition (line ~145):
```
Archetype profile: Pre-computed Firestore document (`archetype_profiles` collection) containing core cards, signature cards, variable cards, and variant metadata (variantName, parentArchetype) for a deck variant.
```

- [ ] **Step 3: Commit**

```bash
git add docs/specs/archetype-profiler.md CONTEXT.md
git commit -m "docs: update archetype profiler spec and context for variant-based simplification"
```

---

### Task 25: Final verification

- [ ] **Step 1: Typecheck**

```bash
pnpm typecheck
```

Expected: 0 errors

- [ ] **Step 2: Lint**

```bash
pnpm lint
```

Expected: 0 errors

- [ ] **Step 3: Full test suite**

```bash
pnpm test -- --run
```

Expected: all tests PASS

- [ ] **Step 4: Commit any remaining changes**

```bash
git add -A
git commit -m "chore: final verification — typecheck, lint, tests passing"
```
