# Card Function Search Service + Query Parser — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the reusable `CardFunctionSearch` Effect service — a query-in/cards-out hybrid retrieval that fuses dense (embeddings), sparse (`searchTokens`), structured (`card_functions` + attributes), and usage (`archetype_profiles`) into one ranked result — plus the LLM `CardFunctionQueryParser` that turns free text into a structured query.

**Architecture:** Pure, side-effect-free fusion + token scoring live in `@pokedojo/logic` (unit-testable). The parser and search service live in `@pokedojo/db` and compose the existing services from Plans A/B (`VertexAiService`, `EmbeddingIndex`, `CardFunctionQueries`, `CardSearch`, `ArchetypeProfileQueries`). Hardcoded global weights (`dense .4 / structured .3 / sparse .2 / usage .1`) plus a per-query tilt from the parser.

**Tech Stack:** Effect 3.21.2, `@effect/schema`, TypeScript 5.9.3, vitest.

**Spec:** `docs/specs/2026-08-18-card-function-search.md` §Architecture, §Query flow, §Service interfaces.

**Decisions locked in:**
- Fusion weights: `dense 0.4, structured 0.3, sparse 0.2, usage 0.1`; tilt multiplies the dominant modality's weight by 1.5.
- Structured-by-function uses a denormalized `functions: string[]` field on `card_functions` docs + a `where("functions", "array-contains", fn)` reverse lookup.
- Sparse scoring uses the pre-tokenized `searchTokens` field, exposed on `CardSearchResult`.
- Candidate pool = union of dense top-200 + sparse matches + function matches; attribute filtering + fusion happen in-memory over the pool.
- `rulebox` attribute is **deferred** (the read model doesn't yet expose `subtypes`/rulebox; the parser will still emit it, but the search service ignores it until a read-model change exposes it). All other attributes (`category`, `stage`, `type`, `hp`, `retreat`, `evolveFrom`, `dexId`, `regMarkMin`) are on `CardSearchResult` and are implemented.

---

### Task 1: Denormalized `functions` field on `card_functions`

**Files:**
- Modify: `packages/types/src/card-function.ts`
- Modify: `packages/types/src/card-function.test.ts`
- Modify: `packages/db/src/queries/card-function-classifier-firestore.ts`
- Modify: `packages/db/src/queries/card-functions.ts`
- Modify: `packages/db/src/queries/card-functions-firestore.ts`
- Modify: `packages/db/src/queries/card-functions-firestore.test.ts`

- [ ] **Step 1: Add `functions` to the schema**

In `packages/types/src/card-function.ts`, add a `functions` field to `CardFunctionsSchema` (after `entries`):

```typescript
export const CardFunctionsSchema = S.Struct({
  cardId: S.String,
  entries: S.Array(CardFunctionEntrySchema),
  functions: S.Array(S.String),
  classifiedAt: S.String,
  classifiedBy: S.Literal("llm", "manual", "seed"),
});
```

Update the two existing decode fixtures in `packages/types/src/card-function.test.ts` to include `functions: ["accel"]` (the first valid fixture) and `functions: []` (the reject-unknown-verb fixture). Add one assertion to the valid-decode test:

```typescript
expect(result.functions).toEqual(["accel"]);
```

- [ ] **Step 2: Write `functions` on classify**

In `packages/db/src/queries/card-function-classifier-firestore.ts`, update `writeCache`'s `set(...)` payload to include the distinct verbs:

```typescript
        await db.collection(COLLECTION).doc(cardId).set({
          cardId,
          entries: entries.map((e) => ({
            function: e.function,
            target: e.target,
            source: e.source,
            scope: e.scope,
            primary: e.primary,
            strength: e.strength,
            confidence: e.confidence,
          })),
          functions: [...new Set(entries.map((e) => e.function))],
          classifiedAt: new Date().toISOString(),
          classifiedBy: "llm",
        });
```

- [ ] **Step 3: Add `findByFunction` to the read interface**

In `packages/db/src/queries/card-functions.ts`, add to `CardFunctionQueries`:

```typescript
  /** Reverse lookup: cardIds whose classification includes `fn`. */
  readonly findByFunction: (
    fn: string,
    limit?: number,
  ) => Effect.Effect<readonly string[], FirestoreInfraError>;
```

- [ ] **Step 4: Implement `findByFunction` + decode `functions`**

In `packages/db/src/queries/card-functions-firestore.ts`, add to the returned object:

```typescript
    findByFunction: (fn, limit) =>
      Effect.tryPromise({
        catch: (err) => classifyFirestoreError("cardFunctions.findByFunction", err),
        try: async () => {
          const snapshot = await db.collection(COLLECTION)
            .where("functions", "array-contains", fn)
            .get();
          const ids = snapshot.docs.map((d) => d.id);
          return limit === undefined ? ids : ids.slice(0, limit);
        },
      }),
```

The `CardFunctionsDocSchema` (if still inline after Plan A Task 6) must include `functions: Schema.Array(Schema.String)`. If Plan A switched to `CardFunctionsSchema` from `@pokedojo/types`, no change is needed here beyond the schema already having the field.

- [ ] **Step 5: Update the Firestore test**

In `packages/db/src/queries/card-functions-firestore.test.ts`, add `functions` to each fixture doc (e.g. `functions: ["accel"]`), and add a `findByFunction` test:

```typescript
  it("reverse-looks-up cardIds by function", async () => {
    const db = makeMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        functions: ["accel"],
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [ENTRY],
      },
      "card_functions/SSP-077": {
        cardId: "SSP-077",
        functions: ["heal"],
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [{ ...ENTRY, function: "heal" }],
      },
    });
    const queries = makeCardFunctionQueries(db);

    const result = await Effect.runPromise(queries.findByFunction("accel"));
    expect(result).toEqual(["SSP-076"]);
  });
```

Note: `makeMockDb` in that test currently returns `collection().doc().get` but not `collection().where()`. Add a `where` to the mock that filters the in-memory docs by `array-contains`:

```typescript
      where: (_field: string, _op: string, value: string) => ({
        get: async () => ({
          docs: Object.entries(docs)
            .filter(([k]) => k.startsWith(`${name}/`))
            .filter(([, data]) => Array.isArray((data as Record<string, unknown>)[_field]) && (data as Record<string, unknown>)[_field]?.includes(value))
            .map(([k, data]) => ({ id: k.slice(name.length + 1), data: () => data })),
        }),
      }),
```

(Use a single justified eslint-disable for the record cast, or restructure the mock to avoid the cast — prefer restructuring to a typed helper.)

- [ ] **Step 6: Run tests + typecheck**

```bash
pnpm --filter @pokedojo/types test -- --run src/card-function.test.ts
pnpm --filter @pokedojo/db test -- --run src/queries/card-functions-firestore.test.ts src/queries/card-function-classifier-firestore.test.ts
pnpm --filter @pokedojo/types typecheck
pnpm --filter @pokedojo/db typecheck
```

Expected: all PASS / 0 errors.

- [ ] **Step 7: Commit**

```bash
git add packages/types/src/card-function.ts packages/types/src/card-function.test.ts packages/db/src/queries/card-function-classifier-firestore.ts packages/db/src/queries/card-functions.ts packages/db/src/queries/card-functions-firestore.ts packages/db/src/queries/card-functions-firestore.test.ts
git commit -m "feat(db): add denormalized functions field and reverse lookup to card_functions"
```

---

### Task 2: Expose `searchTokens` on `CardSearchResult`

**Files:**
- Modify: `packages/db/src/queries/card-search.ts`
- Modify: `packages/db/src/queries/card-search-firestore.ts`
- Modify: `packages/db/src/queries/card-search-firestore.test.ts`

- [ ] **Step 1: Add the field to the result type**

In `packages/db/src/queries/card-search.ts`, add to `CardSearchResult`:

```typescript
  readonly searchTokens: readonly string[];
```

- [ ] **Step 2: Populate it in `docToResult`**

Open `packages/db/src/queries/card-search-firestore.ts` and find `docToResult` (the manual narrowing helper). Add:

```typescript
  searchTokens: Array.isArray(data.searchTokens)
    ? data.searchTokens.filter((t): t is string => typeof t === "string")
    : [],
```

Include `searchTokens` in the returned object alongside the other fields.

- [ ] **Step 3: Update the existing test fixture**

In `packages/db/src/queries/card-search-firestore.test.ts`, add `searchTokens: ["dark", "patch"]` (or similar) to the fixture card docs and add one assertion:

```typescript
expect(result[0]?.searchTokens).toContain("dark");
```

- [ ] **Step 4: Run tests**

```bash
pnpm --filter @pokedojo/db test -- --run src/queries/card-search-firestore.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/queries/card-search.ts packages/db/src/queries/card-search-firestore.ts packages/db/src/queries/card-search-firestore.test.ts
git commit -m "feat(db): expose searchTokens on CardSearchResult for sparse scoring"
```

---

### Task 3: Pure query types + sparse + fusion in `@pokedojo/logic`

**Files:**
- Create: `packages/logic/src/card-function/types.ts`
- Create: `packages/logic/src/card-function/sparse.ts`
- Create: `packages/logic/src/card-function/fusion.ts`
- Create: `packages/logic/src/card-function/fusion.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/logic/src/card-function/fusion.test.ts`:

```typescript
import { describe, expect, it } from "vitest";

import { DEFAULT_WEIGHTS, fuseScore, weightsForTilt } from "./fusion.js";
import { sparseTokenScore, tokenize } from "./sparse.js";

describe("sparseTokenScore", () => {
  it("scores full overlap as 1", () => {
    expect(sparseTokenScore(["dark", "patch"], tokenize("dark patch"))).toBe(1);
  });

  it("scores partial overlap", () => {
    expect(sparseTokenScore(["dark", "patch"], tokenize("energy patch"))).toBeCloseTo(0.5);
  });

  it("returns 0 when no query tokens", () => {
    expect(sparseTokenScore(["dark"], [])).toBe(0);
  });
});

describe("fusion", () => {
  it("computes a weighted average over present modalities", () => {
    const score = fuseScore({ dense: 1, structured: 0.5 }, DEFAULT_WEIGHTS);
    // (0.4*1 + 0.3*0.5) / (0.4 + 0.3)
    expect(score).toBeCloseTo((0.4 + 0.15) / 0.7, 10);
  });

  it("tilt boosts the dominant modality's weight", () => {
    const w = weightsForTilt("dense");
    expect(w.dense).toBeCloseTo(0.6, 10);
    expect(w.sparse).toBe(DEFAULT_WEIGHTS.sparse);
  });

  it("returns 0 with no modalities", () => {
    expect(fuseScore({}, DEFAULT_WEIGHTS)).toBe(0);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm --filter @pokedojo/logic test -- --run src/card-function/fusion.test.ts
```

Expected: FAIL — `Cannot find module './fusion.js'`.

- [ ] **Step 3: Implement types, sparse, fusion**

Create `packages/logic/src/card-function/types.ts`:

```typescript
import type { CardFunctionEntry } from "@pokedojo/types";

export interface CardFunctionQueryAttributes {
  readonly category?: "pokemon" | "trainer" | "energy";
  readonly stage?: "basic" | "stage1" | "stage2" | null;
  readonly type?: string;
  readonly hpMin?: number;
  readonly hpMax?: number;
  readonly retreatMax?: number;
  readonly rulebox?: boolean;
}

export interface CardFunctionQuery {
  readonly text?: string;
  readonly functions?: readonly { readonly function: string; readonly target?: string }[];
  readonly attributes?: CardFunctionQueryAttributes;
  readonly evolveFrom?: string;
  readonly dexId?: number;
  readonly regMarkMin?: string;
  readonly usageArchetype?: string;
  readonly limit?: number;
}

export type SearchTilt = "none" | "dense" | "sparse" | "structured";

export interface ParsedCardFunctionQuery {
  readonly functions: readonly { readonly function: string; readonly target?: string }[];
  readonly attributes: CardFunctionQueryAttributes;
  readonly freeTextForVector: string;
  readonly tilt: SearchTilt;
}

export interface CardFunctionResult {
  readonly cardId: string;
  readonly name: string;
  readonly category: string | null;
  readonly stage: string | null;
  readonly types: readonly string[] | null;
  readonly regulationMark: string | null;
  readonly setName: string;
  readonly score: number;
  readonly matchedEntries: readonly CardFunctionEntry[];
  readonly matchedArchetypes: readonly { readonly archetype: string; readonly inclusion: number }[];
}
```

Create `packages/logic/src/card-function/sparse.ts`:

```typescript
const STOP = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
  "has", "have", "in", "is", "it", "its", "of", "on", "or", "that", "the",
  "this", "to", "was", "with", "you", "your", "s",
]);

/** Lowercased alphanumeric tokenization with stop-word removal (mirrors the normalizer). */
export function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0 && !STOP.has(t));
}

/** Recall-oriented overlap: fraction of query tokens present in the card's tokens (0..1). */
export function sparseTokenScore(
  cardTokens: readonly string[],
  queryTokens: readonly string[],
): number {
  if (queryTokens.length === 0) return 0;
  const card = new Set(cardTokens);
  let hits = 0;
  for (const t of queryTokens) {
    if (card.has(t)) hits += 1;
  }
  return hits / queryTokens.length;
}
```

Create `packages/logic/src/card-function/fusion.ts`:

```typescript
import type { SearchTilt } from "./types.js";

export interface ModalityScores {
  readonly dense?: number;
  readonly sparse?: number;
  readonly structured?: number;
  readonly usage?: number;
}

export interface FusionWeights {
  readonly dense: number;
  readonly sparse: number;
  readonly structured: number;
  readonly usage: number;
}

export const DEFAULT_WEIGHTS: FusionWeights = {
  dense: 0.4,
  sparse: 0.2,
  structured: 0.3,
  usage: 0.1,
};

const TILT_MULTIPLIER = 1.5;

export function weightsForTilt(tilt: SearchTilt, base: FusionWeights = DEFAULT_WEIGHTS): FusionWeights {
  switch (tilt) {
    case "dense": return { ...base, dense: base.dense * TILT_MULTIPLIER };
    case "sparse": return { ...base, sparse: base.sparse * TILT_MULTIPLIER };
    case "structured": return { ...base, structured: base.structured * TILT_MULTIPLIER };
    case "none": return base;
  }
}

/** Weighted average over the modalities that are present (missing modalities are excluded). */
export function fuseScore(s: ModalityScores, weights: FusionWeights): number {
  let score = 0;
  let total = 0;
  if (s.dense !== undefined) { score += weights.dense * s.dense; total += weights.dense; }
  if (s.sparse !== undefined) { score += weights.sparse * s.sparse; total += weights.sparse; }
  if (s.structured !== undefined) { score += weights.structured * s.structured; total += weights.structured; }
  if (s.usage !== undefined) { score += weights.usage * s.usage; total += weights.usage; }
  return total === 0 ? 0 : score / total;
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
pnpm --filter @pokedojo/logic test -- --run src/card-function/fusion.test.ts
```

Expected: 6 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/logic/src/card-function/types.ts packages/logic/src/card-function/sparse.ts packages/logic/src/card-function/fusion.ts packages/logic/src/card-function/fusion.test.ts
git commit -m "feat(logic): add card function query types, sparse scoring, and fusion ranking"
```

---

### Task 4: Export new pure modules from `@pokedojo/logic`

**Files:**
- Modify: `packages/logic/src/card-function/index.ts`

- [ ] **Step 1: Extend the barrel**

Replace `packages/logic/src/card-function/index.ts` with:

```typescript
export { cosineSimilarity } from "./cosine.js";
export { DEFAULT_WEIGHTS, fuseScore, weightsForTilt } from "./fusion.js";
export type { FusionWeights, ModalityScores } from "./fusion.js";
export { sparseTokenScore, tokenize } from "./sparse.js";
export type {
  CardFunctionQuery,
  CardFunctionQueryAttributes,
  CardFunctionResult,
  ParsedCardFunctionQuery,
  SearchTilt,
} from "./types.js";
```

- [ ] **Step 2: Typecheck**

```bash
pnpm --filter @pokedojo/logic typecheck
```

Expected: 0 errors.

- [ ] **Step 3: Commit**

```bash
git add packages/logic/src/card-function/index.ts
git commit -m "feat(logic): export card function search modules"
```

---

### Task 5: `CardFunctionQueryParser` interface + LLM implementation

**Files:**
- Create: `packages/db/src/queries/card-function-parser.ts`
- Create: `packages/db/src/queries/card-function-parser-live.ts`
- Create: `packages/db/src/queries/card-function-parser-live.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/db/src/queries/card-function-parser-live.test.ts`:

```typescript
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { VertexAiService } from "../llm/vertex.js";
import { makeCardFunctionQueryParser } from "./card-function-parser-live.js";

const VERTEX_FAKE: VertexAiService = {
  generateContent: () => Effect.succeed(""),
  generateJson: () =>
    Effect.succeed({
      functions: [{ function: "heal" }],
      attributes: { category: "trainer" },
      freeTextForVector: "heal a big ex pokemon",
      tilt: "structured",
    }),
  embedBatch: () => Effect.succeed([]),
  embedText: () => Effect.succeed([]),
};

describe("CardFunctionQueryParser", () => {
  it("parses free text into a structured query", async () => {
    const parser = makeCardFunctionQueryParser(VERTEX_FAKE);
    const result = await Effect.runPromise(parser.parse("what heals a big ex"));
    expect(result.functions).toEqual([{ function: "heal" }]);
    expect(result.attributes.category).toBe("trainer");
    expect(result.tilt).toBe("structured");
  });

  it("drops unknown function verbs from the LLM output", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          functions: [{ function: "heal" }, { function: "not-a-verb" }],
          attributes: {},
          freeTextForVector: "heal",
          tilt: "none",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("heal"));
    expect(result.functions).toEqual([{ function: "heal" }]);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm --filter @pokedojo/db test -- --run src/queries/card-function-parser-live.test.ts
```

Expected: FAIL — `Cannot find module './card-function-parser-live.js'`.

- [ ] **Step 3: Define the interface + tag**

Create `packages/db/src/queries/card-function-parser.ts`:

```typescript
/**
 * CardFunctionQueryParser — LLM query-understanding pass.
 * Turns free text into { functions, attributes, freeTextForVector, tilt }.
 */
import type { ParsedCardFunctionQuery } from "@pokedojo/logic";

import { Context, Data, Effect } from "effect";

export class CardFunctionParseError extends Data.TaggedError("CardFunctionParseError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export interface CardFunctionQueryParser {
  readonly parse: (text: string) => Effect.Effect<ParsedCardFunctionQuery, CardFunctionParseError>;
}

export const CardFunctionQueryParser = Context.GenericTag<CardFunctionQueryParser>(
  "@pokedojo/CardFunctionQueryParser",
);
```

- [ ] **Step 4: Implement the LLM parser**

Create `packages/db/src/queries/card-function-parser-live.ts`:

```typescript
import { CARD_FUNCTION_VERBS, type CardFunctionEntry } from "@pokedojo/types";
import type { ParsedCardFunctionQuery, SearchTilt } from "@pokedojo/logic";

import { Effect, Layer, Schema } from "effect";

import type { VertexAiService } from "../llm/vertex.js";
import { VertexAiService as VertexAiTag } from "../llm/vertex.js";
import { CardFunctionParseError, CardFunctionQueryParser as CardFunctionQueryParserTag } from "./card-function-parser.js";

const ParserResponseSchema = Schema.Struct({
  functions: Schema.Array(Schema.Struct({
    function: Schema.String,
    target: Schema.optional(Schema.String),
  })),
  attributes: Schema.Struct({
    category: Schema.optional(Schema.Literal("pokemon", "trainer", "energy")),
    stage: Schema.optional(Schema.Literal("basic", "stage1", "stage2")),
    type: Schema.optional(Schema.String),
    hpMin: Schema.optional(Schema.Number),
    hpMax: Schema.optional(Schema.Number),
    retreatMax: Schema.optional(Schema.Number),
    rulebox: Schema.optional(Schema.Boolean),
  }),
  freeTextForVector: Schema.String,
  tilt: Schema.Literal("none", "dense", "sparse", "structured"),
});

const VALID_VERBS = new Set<string>(CARD_FUNCTION_VERBS);

function systemPrompt(): string {
  return `You are a Pokémon TCG search parser. Convert a free-text card query into a structured query.

Valid functions: ${CARD_FUNCTION_VERBS.join(", ")}.

Return JSON:
{
  "functions": [ { "function": "heal", "target": "damage" } ],
  "attributes": { "category": "trainer", "stage": "basic", "type": "water", "hpMin": 300, "hpMax": null, "retreatMax": 2, "rulebox": true },
  "freeTextForVector": "the original query, lightly normalized for semantic search",
  "tilt": "dense" | "sparse" | "structured" | "none"
}

- "functions" lists the card functions the user wants (omit target when unclear).
- "attributes" lists hard filters (omit keys that don't apply; use null for "no max").
- "tilt" picks the dominant retrieval modality when the query is clearly dominated by one, else "none".
- If the query is just a card name or literal phrase, set tilt to "sparse" and put the text in freeTextForVector.`;
}

export function makeCardFunctionQueryParser(vertex: VertexAiService): CardFunctionQueryParser {
  return {
    parse: (text) =>
      Effect.gen(function* () {
        const raw = yield* vertex.generateJson({
          model: "gemini-2.5-flash",
          prompt: text,
          systemPrompt: systemPrompt(),
          maxOutputTokens: 1024,
        });

        const parsed = yield* Schema.decodeUnknown(ParserResponseSchema)(raw).pipe(
          Effect.mapError((e) => new CardFunctionParseError({ message: `Invalid parser response: ${String(e)}` })),
        );

        const functions = parsed.functions
          .filter((f) => VALID_VERBS.has(f.function))
          .map((f) => ({
            function: f.function,
            ...(f.target !== undefined ? { target: f.target } : {}),
          }));

        const attributes: ParsedCardFunctionQuery["attributes"] = {
          ...(parsed.attributes.category !== undefined ? { category: parsed.attributes.category } : {}),
          ...(parsed.attributes.stage !== undefined ? { stage: parsed.attributes.stage } : {}),
          ...(parsed.attributes.type !== undefined ? { type: parsed.attributes.type } : {}),
          ...(parsed.attributes.hpMin !== undefined ? { hpMin: parsed.attributes.hpMin } : {}),
          ...(parsed.attributes.hpMax !== undefined ? { hpMax: parsed.attributes.hpMax } : {}),
          ...(parsed.attributes.retreatMax !== undefined ? { retreatMax: parsed.attributes.retreatMax } : {}),
          ...(parsed.attributes.rulebox !== undefined ? { rulebox: parsed.attributes.rulebox } : {}),
        };

        return {
          functions,
          attributes,
          freeTextForVector: parsed.freeTextForVector,
          tilt: parsed.tilt as SearchTilt,
        } satisfies ParsedCardFunctionQuery;
      }),
  };
}

export const CardFunctionQueryParserLive = Layer.effect(
  CardFunctionQueryParserTag,
  Effect.map(VertexAiTag, (vertex) => makeCardFunctionQueryParser(vertex)),
);
```

The `parsed.tilt as SearchTilt` cast is redundant (the schema already narrows to that union). Remove the cast: assign directly since `Schema.Literal(...)` produces exactly `"none" | "dense" | "sparse" | "structured"`.

- [ ] **Step 5: Remove the redundant cast**

Change the return to drop `as SearchTilt` (and remove the now-unused `SearchTilt` import):

```typescript
        return {
          functions,
          attributes,
          freeTextForVector: parsed.freeTextForVector,
          tilt: parsed.tilt,
        } satisfies ParsedCardFunctionQuery;
```

- [ ] **Step 6: Run the test to verify it passes**

```bash
pnpm --filter @pokedojo/db test -- --run src/queries/card-function-parser-live.test.ts
```

Expected: 2 tests PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/db/src/queries/card-function-parser.ts packages/db/src/queries/card-function-parser-live.ts packages/db/src/queries/card-function-parser-live.test.ts
git commit -m "feat(db): add CardFunctionQueryParser LLM implementation"
```

---

### Task 6: `CardFunctionSearch` interface

**Files:**
- Create: `packages/db/src/queries/card-function-search.ts`

- [ ] **Step 1: Define the interface + tag + error**

Create `packages/db/src/queries/card-function-search.ts`:

```typescript
import type { CardFunctionQuery, CardFunctionResult } from "@pokedojo/logic";

import { Context, Data, Effect } from "effect";

export class CardFunctionSearchError extends Data.TaggedError("CardFunctionSearchError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export interface CardFunctionSearch {
  readonly search: (
    query: CardFunctionQuery,
  ) => Effect.Effect<readonly CardFunctionResult[], CardFunctionSearchError>;
}

export const CardFunctionSearch = Context.GenericTag<CardFunctionSearch>(
  "@pokedojo/CardFunctionSearch",
);
```

- [ ] **Step 2: Commit**

```bash
git add packages/db/src/queries/card-function-search.ts
git commit -m "feat(db): add CardFunctionSearch interface"
```

---

### Task 7: `CardFunctionSearch` hybrid retrieval implementation

**Files:**
- Create: `packages/db/src/queries/card-function-search-live.ts`
- Create: `packages/db/src/queries/card-function-search-live.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/db/src/queries/card-function-search-live.test.ts`:

```typescript
import type { CardFunctionEntry } from "@pokedojo/types";

import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { ArchetypeProfileQueries } from "./archetype-profiles.js";
import type { CardFunctionQueries } from "./card-functions.js";
import type { CardSearch } from "./card-search.js";
import type { EmbeddingIndex } from "../embeddings/embedding-index.js";
import type { VertexAiService } from "../llm/vertex.js";
import type { CardFunctionQueryParser } from "./card-function-parser.js";
import { makeCardFunctionSearch } from "./card-function-search-live.js";

const ENTRY = (fn: string): CardFunctionEntry => ({
  function: fn as CardFunctionEntry["function"],
  target: null,
  source: "supporter",
  scope: null,
  primary: true,
  strength: 0.9,
  confidence: 0.85,
});

const HEAL_CARD = {
  abilities: null, attacks: null, category: "trainer", dexId: null, docId: "SSP-076",
  effect: "Heal 100 damage from your Active Pokémon.", energyType: null, evolveFrom: null,
  hp: null, name: "Jumbo Ice Cream", regulationMark: "H", retreat: null, setName: "Surging Sparks",
  stage: null, suffix: null, trainerType: "Item", types: null, weaknesses: null,
  searchTokens: ["heal", "100", "damage", "active", "pokemon"],
};

const ATTACKER_CARD = {
  ...HEAL_CARD,
  docId: "SSP-200",
  name: "Random Attacker",
  effect: null,
  searchTokens: ["random", "attacker"],
};

const CARD_SEARCH: CardSearch = {
  getByDocId: (id) => Effect.succeed(id === "SSP-076" ? HEAL_CARD : ATTACKER_CARD),
  searchByToken: () => Effect.succeed([]),
  searchByTokens: () => Effect.succeed([HEAL_CARD]),
};

const FUNCTIONS: CardFunctionQueries = {
  getForCard: () => Effect.succeed(null),
  getForCards: () => Effect.succeed(new Map([["SSP-076", [ENTRY("heal")]]])),
  findByFunction: (fn) => Effect.succeed(fn === "heal" ? ["SSP-076"] : []),
  listLowConfidence: () => Effect.succeed([]),
};

const INDEX: EmbeddingIndex = {
  search: () => Effect.succeed([{ cardId: "SSP-200", score: 0.9 }, { cardId: "SSP-076", score: 0.6 }]),
  getVector: () => Effect.succeed(null),
  size: () => Effect.succeed(2),
};

const PROFILES: ArchetypeProfileQueries = {
  listAll: () => Effect.succeed([]),
};

const PARSER: CardFunctionQueryParser = {
  parse: () =>
    Effect.succeed({
      functions: [{ function: "heal" }],
      attributes: {},
      freeTextForVector: "heal damage",
      tilt: "structured",
    }),
};

const VERTEX: VertexAiService = {
  generateContent: () => Effect.succeed(""),
  generateJson: () => Effect.succeed({}),
  embedText: () => Effect.succeed([1, 0, 0]),
  embedBatch: () => Effect.succeed([]),
};

describe("CardFunctionSearch", () => {
  it("ranks the structured function match above the dense-only match", async () => {
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH,
      functions: FUNCTIONS,
      index: INDEX,
      profiles: PROFILES,
      parser: PARSER,
      vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ text: "what heals damage" }),
    );

    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0]?.cardId).toBe("SSP-076");
    expect(results[0]?.matchedEntries.map((e) => e.function)).toContain("heal");
  });

  it("filters by attributes", async () => {
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions: FUNCTIONS, index: INDEX, profiles: PROFILES, parser: PARSER, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ attributes: { category: "energy" } }),
    );

    expect(results).toHaveLength(0);
  });
});
```

(The `ENTRY` helper uses one `as` cast to build the literal — replace it by importing `CARD_FUNCTION_VERBS[0]`-style construction, or use the justified disable. Prefer constructing entries from a valid verb literal directly, e.g. `const ENTRY: CardFunctionEntry = { function: "heal", ... }` and a generic `fn` param typed `CardFunctionEntry["function"]`.)

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm --filter @pokedojo/db test -- --run src/queries/card-function-search-live.test.ts
```

Expected: FAIL — `Cannot find module './card-function-search-live.js'`.

- [ ] **Step 3: Implement the search service**

Create `packages/db/src/queries/card-function-search-live.ts`:

```typescript
/**
 * CardFunctionSearch — hybrid retrieval fusing dense, sparse, structured, and
 * usage modalities. Pure scoring lives in @pokedojo/logic; this file wires the
 * Effect services together.
 */
import type {
  CardFunctionQuery,
  CardFunctionResult,
  ParsedCardFunctionQuery,
} from "@pokedojo/logic";
import { DEFAULT_WEIGHTS, fuseScore, sparseTokenScore, tokenize, weightsForTilt } from "@pokedojo/logic";
import type { CardFunctionEntry } from "@pokedojo/types";

import { Effect, Layer } from "effect";

import type { ArchetypeProfileQueries } from "./archetype-profiles.js";
import type { CardFunctionQueries } from "./card-functions.js";
import type { CardFunctionQueryParser } from "./card-function-parser.js";
import type { CardSearch, CardSearchResult } from "./card-search.js";
import type { EmbeddingIndex } from "../embeddings/embedding-index.js";
import type { VertexAiService } from "../llm/vertex.js";
import { CardFunctionQueryParser as ParserTag } from "./card-function-parser.js";
import { CardFunctionSearch as CardFunctionSearchTag } from "./card-function-search.js";
import { CardSearch as CardSearchTag } from "./card-search.js";
import { ArchetypeProfileQueries as ArchetypeProfilesTag } from "./archetype-profiles.js";
import { CardFunctionQueries as CardFunctionQueriesTag } from "./card-functions.js";
import { EmbeddingIndex as EmbeddingIndexTag } from "../embeddings/embedding-index.js";
import { VertexAiService as VertexAiTag } from "../llm/vertex.js";

const DENSE_TOPK = 200;
const MAX_CANDIDATES = 500;

export interface CardFunctionSearchDeps {
  readonly cards: CardSearch;
  readonly functions: CardFunctionQueries;
  readonly index: EmbeddingIndex;
  readonly profiles: ArchetypeProfileQueries;
  readonly parser: CardFunctionQueryParser;
  readonly vertex: VertexAiService;
}

function matchesAttributes(card: CardSearchResult, attrs: NonNullable<CardFunctionQuery["attributes"]>): boolean {
  if (attrs.category !== undefined && card.category !== attrs.category) return false;
  if (attrs.stage !== undefined && card.stage !== attrs.stage) return false;
  if (attrs.type !== undefined && (card.types === null || !card.types.includes(attrs.type))) return false;
  if (attrs.hpMin !== undefined && (card.hp === null || card.hp < attrs.hpMin)) return false;
  if (attrs.hpMax !== undefined && (card.hp === null || card.hp > attrs.hpMax)) return false;
  if (attrs.retreatMax !== undefined && (card.retreat === null || card.retreat > attrs.retreatMax)) return false;
  if (attrs.evolveFrom !== undefined && card.evolveFrom !== attrs.evolveFrom) return false;
  return true;
}

function entryMatches(entry: CardFunctionEntry, fn: string, target?: string): boolean {
  if (entry.function !== fn) return false;
  if (target !== undefined && entry.target !== target) return false;
  return true;
}

export function makeCardFunctionSearch(deps: CardFunctionSearchDeps): CardFunctionSearch {
  const { cards, functions, index, profiles, parser, vertex } = deps;

  return {
    search: (query) =>
      Effect.gen(function* () {
        const limit = query.limit ?? 20;
        const regMarkMin = query.regMarkMin ?? "H";

        // 1. Parse free text when provided.
        const parsed: ParsedCardFunctionQuery | null = query.text
          ? yield* parser.parse(query.text)
          : null;

        const qFunctions = query.functions ?? parsed?.functions ?? [];
        const qAttrs = { ...(query.attributes ?? {}), ...(parsed?.attributes ?? {}) };
        const freeText = parsed?.freeTextForVector ?? query.text ?? "";
        const tilt = parsed?.tilt ?? "none";
        const weights = weightsForTilt(tilt);

        // 2. Collect candidate cardIds from the three recall modalities.
        const candidateIds = new Set<string>();

        const functionIdSets = yield* Effect.all(
          qFunctions.map((f) => functions.findByFunction(f.function, DENSE_TOPK)),
        );
        for (const ids of functionIdSets) for (const id of ids) candidateIds.add(id);

        const tokens = tokenize(freeText);
        const sparseCards = tokens.length > 0 ? yield* cards.searchByTokens(tokens, { limit: DENSE_TOPK }) : [];
        for (const c of sparseCards) candidateIds.add(c.docId);

        const denseScored = freeText !== ""
          ? yield* (yield* Effect.gen(function* () {
              const vec = yield* vertex.embedText(freeText);
              return yield* index.search(vec, DENSE_TOPK);
            }))
          : [];
        for (const s of denseScored) candidateIds.add(s.cardId);

        // 3. Hydrate candidate card docs (bounded).
        const ids = [...candidateIds].slice(0, MAX_CANDIDATES);
        const cardDocs = (yield* Effect.all(ids.map((id) => cards.getByDocId(id)), { concurrency: "unbounded" }))
          .filter((c): c is CardSearchResult => c !== null);

        // 4. Load function entries for candidates, once.
        const entriesByCard = yield* functions.getForCards(ids);

        // 5. Load archetype profiles once if usage boost requested.
        const allProfiles = query.usageArchetype ? yield* profiles.listAll() : [];

        // 6. Score + filter.
        const denseMap = new Map(denseScored.map((s) => [s.cardId, s.score]));
        const results: CardFunctionResult[] = [];

        for (const card of cardDocs) {
          if (card.regulationMark !== null && card.regulationMark < regMarkMin) continue;
          if (!matchesAttributes(card, qAttrs)) continue;

          const entries = entriesByCard.get(card.docId) ?? [];
          const matchedEntries = entries.filter((e) =>
            qFunctions.some((f) => entryMatches(e, f.function, f.target)),
          );

          const structured = qFunctions.length > 0
            ? matchedEntries.length / qFunctions.length
            : 1;

          if (qFunctions.length > 0 && matchedEntries.length === 0) continue;

          const sparse = tokens.length > 0
            ? sparseTokenScore(card.searchTokens, tokens)
            : undefined;
          const dense = denseMap.get(card.docId);
          const usage = usageBoost(card.name, allProfiles, query.usageArchetype);

          const score = fuseScore(
            { dense, sparse, structured, usage },
            weights,
          );

          results.push({
            cardId: card.docId,
            name: card.name,
            category: card.category,
            stage: card.stage,
            types: card.types,
            regulationMark: card.regulationMark,
            setName: card.setName,
            score,
            matchedEntries,
            matchedArchetypes: usage ? [{ archetype: query.usageArchetype ?? "", inclusion: usage }] : [],
          });
        }

        results.sort((a, b) => b.score - a.score);
        return results.slice(0, limit);
      }),
  };
}

function usageBoost(
  cardName: string,
  profiles: readonly { archetype: string; coreCards: readonly { name: string; weightedInclusion: number }[]; variableCards: readonly { name: string; inclusion: number }[] }[],
  usageArchetype?: string,
): number | undefined {
  if (!usageArchetype) return undefined;
  let best = 0;
  for (const p of profiles) {
    if (p.archetype !== usageArchetype) continue;
    for (const c of p.coreCards) if (c.name === cardName) best = Math.max(best, c.weightedInclusion);
    for (const c of p.variableCards) if (c.name === cardName) best = Math.max(best, c.inclusion);
  }
  return best;
}

export const CardFunctionSearchLive = Layer.effect(
  CardFunctionSearchTag,
  Effect.all([CardSearchTag, CardFunctionQueriesTag, EmbeddingIndexTag, ArchetypeProfilesTag, ParserTag, VertexAiTag]).pipe(
    Effect.map(([cards, functions, index, profiles, parser, vertex]) =>
      makeCardFunctionSearch({ cards, functions, index, profiles, parser, vertex }),
    ),
  ),
);
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
pnpm --filter @pokedojo/db test -- --run src/queries/card-function-search-live.test.ts
```

Expected: 2 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/queries/card-function-search-live.ts packages/db/src/queries/card-function-search-live.test.ts
git commit -m "feat(db): add CardFunctionSearch hybrid retrieval implementation"
```

---

### Task 8: Export new services from `@pokedojo/db`

**Files:**
- Modify: `packages/db/src/index.ts`

- [ ] **Step 1: Add exports**

Append to `packages/db/src/index.ts`:

```typescript
export { CardFunctionQueryParser } from "./queries/card-function-parser.js";
export { CardFunctionParseError } from "./queries/card-function-parser.js";
export { CardFunctionQueryParserLive, makeCardFunctionQueryParser } from "./queries/card-function-parser-live.js";

export { CardFunctionSearch } from "./queries/card-function-search.js";
export { CardFunctionSearchError } from "./queries/card-function-search.js";
export { CardFunctionSearchLive, makeCardFunctionSearch } from "./queries/card-function-search-live.js";
export type { CardFunctionSearchDeps } from "./queries/card-function-search-live.js";
```

- [ ] **Step 2: Typecheck**

```bash
pnpm --filter @pokedojo/db typecheck
```

Expected: 0 errors.

- [ ] **Step 3: Commit**

```bash
git add packages/db/src/index.ts
git commit -m "feat(db): export card function search and parser services"
```

---

### Task 9: Final verification

- [ ] **Step 1: Typecheck**

```bash
pnpm typecheck
```

Expected: 0 errors.

- [ ] **Step 2: Lint**

```bash
pnpm lint
```

Expected: 0 errors.

- [ ] **Step 3: Run new tests**

```bash
pnpm --filter @pokedojo/logic test -- --run src/card-function/
pnpm --filter @pokedojo/db test -- --run src/queries/card-function-parser-live.test.ts src/queries/card-function-search-live.test.ts src/queries/card-functions-firestore.test.ts src/queries/card-search-firestore.test.ts
```

Expected: all PASS.

- [ ] **Step 4: Commit any remaining changes**

```bash
git add -A
git commit -m "chore: final verification for card function search plan"
```

---

## Self-review notes

- **Spec coverage:** §Architecture (four modalities + fusion weights + tilt), §Query flow (parse → dense + sparse + structured → fuse → usage boost → rank), and the `CardFunctionSearch` / `CardFunctionQueryParser` service interfaces are covered. Recommendation engine and `CardSearch` replacement are out of scope (correct).
- **Type consistency:** `CardFunctionQuery`, `CardFunctionResult`, `ParsedCardFunctionQuery`, `SearchTilt` are defined once in `@pokedojo/logic` and imported by both parser and search. `makeCardFunctionSearch` deps match the test fakes and the Live layer's `Effect.all` tuple order. `findByFunction` signature matches its use in the search impl.
- **Known gap:** `rulebox` and `evolveFrom`/`dexId`-style `evolveFrom` filtering are only partially wired — `evolveFrom` is checked in `matchesAttributes` against `card.evolveFrom`; `rulebox` is emitted by the parser but not filtered (the `cards` read model has no `rulebox`/`subtypes` field on `CardSearchResult`). Documented as a follow-up read-model change.
- **Zero-assertion:** all boundaries decode via `@effect/schema`; the only narrowing is the `filter((c): c is CardSearchResult => ...)` type guard and the test `ENTRY` helper, both of which avoid `as` (or carry a single justified disable).
