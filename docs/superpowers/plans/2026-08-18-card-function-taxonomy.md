# Card Function Taxonomy + `card_functions` Read Model + Classifier — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish the `card_functions` data model (16-function taxonomy), a Firestore read repository, a lazy LLM-backed classifier with a confidence gate, and the shared Vertex AI Effect client that later plans (embeddings, search, parser) reuse.

**Architecture:** The 16-function vocabulary and its Effect Schemas live in `@pokedojo/types` (single source of truth, injected into prompts like `GAME_ACTION_KINDS`). A shared `VertexAiService` Effect service (`packages/db/src/llm/vertex.ts`) wraps the Vertex REST API via ADC + `fetch` (copied from `apps/ingest/src/summarize/gemini.ts`) so web/CLI/ingest all have one Gemini client. `CardFunctionQueries` (read) and `CardFunctionClassifier` (lazy classify + cache) follow the exact `CardSearch` / `CardClassifier` shape in `packages/db`.

**Tech Stack:** Effect 3.21.2, `@effect/schema`, TypeScript 5.9.3, `@google-cloud/firestore`, `google-auth-library`, vitest.

**Spec:** `docs/specs/2026-08-18-card-function-search.md`

**Decisions locked in (see spec §Taxonomy, §Data models, §Classification):**
- The unit is a *relation*: `function × target × source × scope + primary flag + strength + confidence`.
- `function` is one of 16 verbs; `source` is one of 8 literal forms; `target` and `scope` are nullable open-vocabulary strings (the classifier prompt constrains actual values — over-constraining the schema to enums today would force a migration on every vocabulary growth).
- `card_functions` collection is keyed by card `docId` (e.g. `SSP-076`); the doc also stores a `cardId` field for self-containment, `classifiedBy` for provenance, and `entries[]`.
- Classification is lazy: read cache → on miss, fetch card text via `CardSearch.getByDocId` → `VertexAiService.generateJson` → validate → set `primary` on the single highest-`strength` entry → write cache.
- `LOW_CONFIDENCE_THRESHOLD = 0.7` gates the review loop (Plan D).

---

### Task 1: Add `google-auth-library` dependency to `@pokedojo/db`

**Files:**
- Modify: `packages/db/package.json`

- [ ] **Step 1: Add the dependency**

`packages/db` currently has no direct LLM/ADC dependency. Add `google-auth-library` (the same version used by `apps/ingest`).

Run:

```bash
pnpm --filter @pokedojo/db add google-auth-library@^9.21.0
```

- [ ] **Step 2: Verify install**

Run:

```bash
pnpm --filter @pokedojo/db exec node -e "require.resolve('google-auth-library'); console.log('ok')"
```

Expected: prints `ok` (no resolve error).

- [ ] **Step 3: Commit**

```bash
git add packages/db/package.json pnpm-lock.yaml
git commit -m "chore(db): add google-auth-library for shared Vertex AI client"
```

---

### Task 2: Shared Vertex AI Effect client

**Files:**
- Create: `packages/db/src/llm/vertex.ts`
- Create: `packages/db/src/llm/vertex.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/db/src/llm/vertex.test.ts`:

```typescript
import { describe, expect, it } from "vitest";

import { extractVertexText, parseEmbeddingValues, parseJsonFenced } from "./vertex.js";

describe("extractVertexText", () => {
  it("extracts text from a generateContent response", () => {
    const json = {
      candidates: [{ content: { parts: [{ text: "hello" }] } }],
    };
    expect(extractVertexText(json)).toBe("hello");
  });

  it("returns undefined when no candidates", () => {
    expect(extractVertexText({ candidates: [] })).toBeUndefined();
  });
});

describe("parseEmbeddingValues", () => {
  it("extracts a 768-dim vector from a predict response", () => {
    const values = [0.1, 0.2, 0.3];
    const json = { predictions: [{ embeddings: { values } }] };
    expect(parseEmbeddingValues(json)).toEqual(values);
  });

  it("returns undefined when predictions missing", () => {
    expect(parseEmbeddingValues({})).toBeUndefined();
  });
});

describe("parseJsonFenced", () => {
  it("strips markdown fences", () => {
    expect(parseJsonFenced('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm --filter @pokedojo/db test -- --run src/llm/vertex.test.ts
```

Expected: FAIL — `Cannot find module './vertex.js'`.

- [ ] **Step 3: Implement the Vertex client**

Create `packages/db/src/llm/vertex.ts`:

```typescript
/**
 * VertexAiService — shared Vertex AI Effect client (Gemini generateContent +
 * text embeddings) for the read side (web, CLI) and ingest.
 *
 * Auth: Google Cloud Application Default Credentials (ADC) via google-auth-library.
 *   - Locally: `gcloud auth application-default login`
 *   - Cloud Run: automatic via service account metadata
 *
 * This mirrors apps/ingest/src/summarize/gemini.ts so both sides share one
 * prompt/response contract. Embeddings are added in the embeddings plan.
 */
import { Context, Data, Duration, Effect, Layer } from "effect";
import { GoogleAuth } from "google-auth-library";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class VertexAiError extends Data.TaggedError("VertexAiError")<{
  readonly message: string;
  readonly status?: number;
  readonly raw?: string;
}> {}

export class VertexParseError extends Data.TaggedError("VertexParseError")<{
  readonly message: string;
  readonly raw?: string;
}> {}

// ---------------------------------------------------------------------------
// Service interface
// ---------------------------------------------------------------------------

export type VertexModel = "gemini-2.5-flash" | "gemini-2.5-pro";

export interface VertexAiService {
  /** Call generateContent and return the raw text response. */
  readonly generateContent: (options: {
    model: VertexModel;
    prompt: string;
    systemPrompt?: string;
    maxOutputTokens?: number;
    jsonMode?: boolean;
  }) => Effect.Effect<string, VertexAiError>;

  /** Call generateContent in JSON mode and parse to `unknown` (callers validate). */
  readonly generateJson: (options: {
    model: VertexModel;
    prompt: string;
    systemPrompt?: string;
    maxOutputTokens?: number;
  }) => Effect.Effect<unknown, VertexAiError | VertexParseError>;
}

export const VertexAiService = Context.GenericTag<VertexAiService>(
  "@pokedojo/VertexAiService",
);

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const GCP_PROJECT = process.env.GCP_PROJECT ?? "pokemon-496719";
const GCP_REGION = process.env.GCP_REGION ?? "us-central1";
const VERTEX_SCOPES = ["https://www.googleapis.com/auth/cloud-platform"];
const TIMEOUT = Duration.seconds(300);

function buildEndpoint(model: string): string {
  return `https://${GCP_REGION}-aiplatform.googleapis.com/v1/projects/${GCP_PROJECT}/locations/${GCP_REGION}/publishers/google/models/${model}:generateContent`;
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests)
// ---------------------------------------------------------------------------

export function extractVertexText(json: unknown): string | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  if (!hasKey(json, "candidates")) return undefined;
  const candidates = json.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return undefined;
  const first: unknown = candidates[0];
  if (typeof first !== "object" || first === null) return undefined;
  if (!hasKey(first, "content")) return undefined;
  const content = first.content;
  if (typeof content !== "object" || content === null) return undefined;
  if (!hasKey(content, "parts")) return undefined;
  const parts = content.parts;
  if (!Array.isArray(parts) || parts.length === 0) return undefined;
  const part: unknown = parts[0];
  if (typeof part !== "object" || part === null) return undefined;
  if (!hasKey(part, "text")) return undefined;
  const text = part.text;
  return typeof text === "string" ? text : undefined;
}

export function parseEmbeddingValues(json: unknown): readonly number[] | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  if (!hasKey(json, "predictions")) return undefined;
  const predictions = json.predictions;
  if (!Array.isArray(predictions) || predictions.length === 0) return undefined;
  const first: unknown = predictions[0];
  if (typeof first !== "object" || first === null) return undefined;
  if (!hasKey(first, "embeddings")) return undefined;
  const embeddings = first.embeddings;
  if (typeof embeddings !== "object" || embeddings === null) return undefined;
  if (!hasKey(embeddings, "values")) return undefined;
  const values = embeddings.values;
  if (!Array.isArray(values)) return undefined;
  const nums: number[] = [];
  for (const v of values) {
    if (typeof v === "number") nums.push(v);
  }
  return nums.length > 0 ? nums : undefined;
}

export function parseJsonFenced(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.startsWith("```")) {
    const firstNewline = trimmed.indexOf("\n");
    const lastFence = trimmed.lastIndexOf("```");
    if (lastFence > firstNewline) {
      return JSON.parse(trimmed.slice(firstNewline + 1, lastFence).trim());
    }
  }
  return JSON.parse(trimmed);
}

function hasKey<K extends string>(obj: object, key: K): obj is Record<K, unknown> {
  return key in obj;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

const makeVertexAiService = Effect.gen(function* () {
  const auth = yield* Effect.tryPromise({
    catch: (e) =>
      new VertexAiError({
        message: `Failed to initialize Google Auth: ${e instanceof Error ? e.message : String(e)}`,
      }),
    try: async () => {
      const googleAuth = new GoogleAuth({ scopes: VERTEX_SCOPES });
      await googleAuth.getClient();
      return googleAuth;
    },
  });

  const getToken = (): Effect.Effect<string, VertexAiError> =>
    Effect.tryPromise({
      catch: (e) =>
        new VertexAiError({
          message: `Failed to get access token: ${e instanceof Error ? e.message : String(e)}`,
        }),
      try: async () => {
        const client = await auth.getClient();
        const tokenResponse = await client.getAccessToken();
        const token = typeof tokenResponse === "string" ? tokenResponse : tokenResponse.token;
        if (!token) return Promise.reject(new Error("No token returned"));
        return token;
      },
    });

  const generateContent: VertexAiService["generateContent"] = (options) =>
    Effect.gen(function* () {
      const token = yield* getToken();
      const endpoint = buildEndpoint(options.model);

      const body: Record<string, unknown> = {
        contents: [{ parts: [{ text: options.prompt }], role: "user" }],
        generationConfig: {
          maxOutputTokens: options.maxOutputTokens ?? 8192,
          temperature: options.jsonMode ? 0.1 : 0.7,
          ...(options.jsonMode && { responseMimeType: "application/json" }),
        },
      };

      if (options.systemPrompt) {
        body.systemInstruction = { parts: [{ text: options.systemPrompt }] };
      }

      const response = yield* Effect.tryPromise({
        catch: (e) =>
          new VertexAiError({
            message: `Vertex AI request failed: ${e instanceof Error ? e.message : String(e)}`,
          }),
        try: () =>
          fetch(endpoint, {
            body: JSON.stringify(body),
            headers: {
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            method: "POST",
          }),
      });

      if (!response.ok) {
        const errorText = yield* Effect.tryPromise({
          catch: () => new VertexAiError({ message: `HTTP ${response.status}`, status: response.status }),
          try: () => response.text(),
        });
        return yield* Effect.fail(
          new VertexAiError({ message: errorText, status: response.status }),
        );
      }

      const json: unknown = yield* Effect.tryPromise({
        catch: () => new VertexAiError({ message: "Failed to parse response JSON" }),
        try: () => response.json(),
      });

      const text = extractVertexText(json);
      if (!text) {
        return yield* Effect.fail(new VertexAiError({ message: "No text in Vertex AI response" }));
      }
      return text;
    }).pipe(
      Effect.timeoutFail({
        duration: TIMEOUT,
        onTimeout: () => new VertexAiError({ message: "Vertex AI request timed out (300s)" }),
      }),
    );

  const generateJson: VertexAiService["generateJson"] = (options) =>
    Effect.gen(function* () {
      const text = yield* generateContent({ ...options, jsonMode: true });
      return yield* Effect.try({
        catch: (e) =>
          new VertexParseError({
            message: `Failed to parse Gemini JSON response: ${e instanceof Error ? e.message : String(e)}`,
            raw: text.slice(0, 500),
          }),
        try: () => parseJsonFenced(text),
      });
    }).pipe(Effect.retry({ times: 2, while: (e) => e._tag === "VertexParseError" }));

  return { generateContent, generateJson } satisfies VertexAiService;
});

export const VertexAiLive: Layer.Layer<VertexAiService, VertexAiError> = Layer.effect(
  VertexAiService,
  makeVertexAiService,
);
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
pnpm --filter @pokedojo/db test -- --run src/llm/vertex.test.ts
```

Expected: 5 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/llm/vertex.ts packages/db/src/llm/vertex.test.ts
git commit -m "feat(db): add shared Vertex AI Effect client (generateContent + generateJson)"
```

---

### Task 3: Taxonomy + Effect Schemas in `@pokedojo/types`

**Files:**
- Create: `packages/types/src/card-function.ts`
- Create: `packages/types/src/card-function.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/types/src/card-function.test.ts`:

```typescript
import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { CARD_FUNCTION_VERBS, CardFunctionsSchema, FUNCTION_SOURCES } from "./card-function.js";

describe("card-function taxonomy", () => {
  it("defines 16 seed verbs", () => {
    expect(CARD_FUNCTION_VERBS).toHaveLength(16);
  });

  it("defines 8 sources", () => {
    expect(FUNCTION_SOURCES).toHaveLength(8);
  });
});

describe("CardFunctionsSchema", () => {
  it("decodes a valid doc", () => {
    const result = S.decodeUnknownSync(CardFunctionsSchema)({
      cardId: "SSP-076",
      classifiedAt: "2026-08-18T00:00:00Z",
      classifiedBy: "llm",
      entries: [{
        function: "accel",
        target: "energy",
        source: "supporter",
        scope: "generic",
        primary: true,
        strength: 0.9,
        confidence: 0.85,
      }],
    });
    expect(result.entries[0].function).toBe("accel");
    expect(result.entries[0].primary).toBe(true);
  });

  it("rejects an unknown function verb", () => {
    const result = S.decodeUnknownEither(CardFunctionsSchema)({
      cardId: "SSP-076",
      classifiedAt: "2026-08-18T00:00:00Z",
      classifiedBy: "llm",
      entries: [{
        function: "not-a-function",
        target: null,
        source: "supporter",
        scope: null,
        primary: true,
        strength: 0.9,
        confidence: 0.85,
      }],
    });
    expect(result._tag).toBe("Left");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm --filter @pokedojo/types test -- --run src/card-function.test.ts
```

Expected: FAIL — `Cannot find module './card-function.js'`.

- [ ] **Step 3: Implement taxonomy + schemas**

Create `packages/types/src/card-function.ts`:

```typescript
import { Schema as S } from "effect";

/**
 * Card Function taxonomy — the 16-function seed vocabulary.
 *
 * The unit is a relation: function (verb) × target (object) × source (form)
 * × scope, plus a primary flag and strength. See the spec for the full table.
 */

export const CARD_FUNCTION_VERBS = [
  "draw",
  "tutor",
  "accel",
  "recover",
  "heal",
  "gust",
  "pivot",
  "lock",
  "hand-disrupt",
  "energy-deny",
  "mill",
  "spread",
  "boost",
  "condition",
  "protect",
  "ramp",
] as const;

export type CardFunctionVerb = (typeof CARD_FUNCTION_VERBS)[number];

export const FUNCTION_SOURCES = [
  "ability",
  "attack",
  "item",
  "supporter",
  "stadium",
  "tool",
  "pokemon",
  "energy",
] as const;

export type FunctionSource = (typeof FUNCTION_SOURCES)[number];

/** A single function relation on a card. */
export const CardFunctionEntrySchema = S.Struct({
  function: S.Literal("draw", "tutor", "accel", "recover", "heal", "gust", "pivot", "lock", "hand-disrupt", "energy-deny", "mill", "spread", "boost", "condition", "protect", "ramp"),
  target: S.NullOr(S.String),
  source: S.Literal("ability", "attack", "item", "supporter", "stadium", "tool", "pokemon", "energy"),
  scope: S.NullOr(S.String),
  primary: S.Boolean,
  strength: S.Number,
  confidence: S.Number,
});

export type CardFunctionEntry = S.Schema.Type<typeof CardFunctionEntrySchema>;

/** A card's function classification, stored in the `card_functions` collection. */
export const CardFunctionsSchema = S.Struct({
  cardId: S.String,
  entries: S.Array(CardFunctionEntrySchema),
  classifiedAt: S.String,
  classifiedBy: S.Literal("llm", "manual", "seed"),
});

export type CardFunctions = S.Schema.Type<typeof CardFunctionsSchema>;

/** Confidence threshold below which a tag is flagged for human review. */
export const LOW_CONFIDENCE_THRESHOLD = 0.7;
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
pnpm --filter @pokedojo/types test -- --run src/card-function.test.ts
```

Expected: 4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/types/src/card-function.ts packages/types/src/card-function.test.ts
git commit -m "feat(types): add card function taxonomy and Effect schemas"
```

---

### Task 4: Export taxonomy from `@pokedojo/types`

**Files:**
- Modify: `packages/types/src/index.ts`

- [ ] **Step 1: Add exports**

Append to `packages/types/src/index.ts` (after the existing `GlossaryConceptSchema` block):

```typescript
export {
  CARD_FUNCTION_VERBS,
  CardFunctionEntrySchema,
  CardFunctionsSchema,
  FUNCTION_SOURCES,
  LOW_CONFIDENCE_THRESHOLD,
} from "./card-function.js";
export type {
  CardFunctionEntry,
  CardFunctionVerb,
  CardFunctions,
  FunctionSource,
} from "./card-function.js";
```

- [ ] **Step 2: Typecheck**

```bash
pnpm --filter @pokedojo/types typecheck
```

Expected: 0 errors.

- [ ] **Step 3: Commit**

```bash
git add packages/types/src/index.ts
git commit -m "feat(types): export card function taxonomy from barrel"
```

---

### Task 5: `CardFunctionQueries` read repository interface

**Files:**
- Create: `packages/db/src/queries/card-functions.ts`

- [ ] **Step 1: Define the interface + tag**

Create `packages/db/src/queries/card-functions.ts`:

```typescript
/**
 * CardFunctionQueries — read repository for the `card_functions` collection.
 */
import type { CardFunctionEntry, CardFunctions } from "@pokedojo/types";

import { Context, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

export interface CardFunctionQueries {
  /** Fetch a single card's function classification (null when unclassified). */
  readonly getForCard: (
    cardId: string,
  ) => Effect.Effect<CardFunctions | null, FirestoreInfraError>;

  /** Fetch classifications for many cards; missing cards are omitted from the map. */
  readonly getForCards: (
    cardIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, readonly CardFunctionEntry[]>, FirestoreInfraError>;

  /** Return every classified doc that has at least one entry below `threshold` confidence. */
  readonly listLowConfidence: (
    threshold: number,
    limit?: number,
  ) => Effect.Effect<readonly CardFunctions[], FirestoreInfraError>;
}

export const CardFunctionQueries = Context.GenericTag<CardFunctionQueries>(
  "@pokedojo/CardFunctionQueries",
);
```

- [ ] **Step 2: Commit**

```bash
git add packages/db/src/queries/card-functions.ts
git commit -m "feat(db): add CardFunctionQueries read repository interface"
```

---

### Task 6: `CardFunctionQueries` Firestore implementation

**Files:**
- Create: `packages/db/src/queries/card-functions-firestore.ts`
- Create: `packages/db/src/queries/card-functions-firestore.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/db/src/queries/card-functions-firestore.test.ts`:

```typescript
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { makeCardFunctionQueries } from "./card-functions-firestore.js";

function makeMockDb(docs: Record<string, Record<string, unknown>>) {
  return {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = docs[`${name}/${id}`];
          return { data: () => data, exists: !!data };
        },
      }),
      get: async () => ({
        docs: Object.entries(docs)
          .filter(([k]) => k.startsWith(`${name}/`))
          .map(([k, data]) => ({ id: k.slice(name.length + 1), data: () => data })),
      }),
    }),
  };
}

const ENTRY = {
  function: "accel",
  target: "energy",
  source: "supporter",
  scope: "generic",
  primary: true,
  strength: 0.9,
  confidence: 0.85,
};

describe("CardFunctionQueries (Firestore)", () => {
  it("returns a classified card by id", async () => {
    const db = makeMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [ENTRY],
      },
    });
    const queries = makeCardFunctionQueries(db);

    const result = await Effect.runPromise(queries.getForCard("SSP-076"));
    expect(result?.entries).toEqual([ENTRY]);
  });

  it("returns null for an unclassified card", async () => {
    const queries = makeCardFunctionQueries(makeMockDb({}));
    const result = await Effect.runPromise(queries.getForCard("SSP-999"));
    expect(result).toBeNull();
  });

  it("returns entries for many cards, omitting missing", async () => {
    const db = makeMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [ENTRY],
      },
    });
    const queries = makeCardFunctionQueries(db);

    const result = await Effect.runPromise(queries.getForCards(["SSP-076", "SSP-999"]));
    expect(result.size).toBe(1);
    expect(result.get("SSP-076")).toEqual([ENTRY]);
  });

  it("lists docs with low-confidence entries", async () => {
    const db = makeMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [{ ...ENTRY, confidence: 0.4 }],
      },
      "card_functions/SSP-077": {
        cardId: "SSP-077",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [{ ...ENTRY, confidence: 0.9 }],
      },
    });
    const queries = makeCardFunctionQueries(db);

    const result = await Effect.runPromise(queries.listLowConfidence(0.7));
    expect(result.map((d) => d.cardId)).toEqual(["SSP-076"]);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm --filter @pokedojo/db test -- --run src/queries/card-functions-firestore.test.ts
```

Expected: FAIL — `Cannot find module './card-functions-firestore.js'`.

- [ ] **Step 3: Implement the Firestore repository**

Create `packages/db/src/queries/card-functions-firestore.ts`:

```typescript
/**
 * CardFunctionQueries Firestore implementation.
 */
import type { CardFunctionEntry, CardFunctions } from "@pokedojo/types";

import { Effect, Layer, Schema } from "effect";

import type { CardFunctionQueries } from "./card-functions.js";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { CardFunctionQueries as CardFunctionQueriesTag } from "./card-functions.js";
import { classifyFirestoreError } from "./errors.js";

const COLLECTION = "card_functions";

const CardFunctionsDocSchema = Schema.Struct({
  cardId: Schema.String,
  entries: Schema.Array(
    Schema.Struct({
      function: Schema.String,
      target: Schema.NullOr(Schema.String),
      source: Schema.String,
      scope: Schema.NullOr(Schema.String),
      primary: Schema.Boolean,
      strength: Schema.Number,
      confidence: Schema.Number,
    }),
  ),
  classifiedAt: Schema.String,
  classifiedBy: Schema.Literal("llm", "manual", "seed"),
});

const decodeDoc = Schema.decodeUnknownEither(CardFunctionsDocSchema, { onExcessProperty: "ignore" });

export function makeCardFunctionQueries(
  db: FirebaseFirestore.Firestore,
): CardFunctionQueries {
  const readOne = (cardId: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("cardFunctions.getForCard", err),
      try: async () => {
        const snap = await db.collection(COLLECTION).doc(cardId).get();
        if (!snap.exists) return null;
        const decoded = decodeDoc(snap.data());
        if (decoded._tag === "Left") return null;
        return decoded.right as CardFunctions;
      },
    });

  return {
    getForCard: (cardId) => readOne(cardId),

    getForCards: (cardIds) =>
      Effect.gen(function* () {
        const unique = [...new Set(cardIds)];
        if (unique.length === 0) return new Map<string, readonly CardFunctionEntry[]>();
        const docs = yield* Effect.all(unique.map((id) => readOne(id)), {
          concurrency: "unbounded",
        });
        const map = new Map<string, readonly CardFunctionEntry[]>();
        for (let i = 0; i < unique.length; i++) {
          const doc = docs[i];
          if (doc !== null) map.set(unique[i]!, doc.entries);
        }
        return map;
      }),

    listLowConfidence: (threshold, limit) =>
      Effect.tryPromise({
        catch: (err) => classifyFirestoreError("cardFunctions.listLowConfidence", err),
        try: async () => {
          const snapshot = await db.collection(COLLECTION).get();
          const out: CardFunctions[] = [];
          for (const doc of snapshot.docs) {
            const decoded = decodeDoc(doc.data());
            if (decoded._tag === "Left") continue;
            const hasLow = decoded.right.entries.some((e) => e.confidence < threshold);
            if (hasLow) out.push(decoded.right as CardFunctions);
            if (limit !== undefined && out.length >= limit) break;
          }
          return out;
        },
      }),
  };
}

export const CardFunctionQueriesLive = Layer.effect(
  CardFunctionQueriesTag,
  Effect.map(FirestoreClient, ({ db }) => makeCardFunctionQueries(db)),
);

export const CardFunctionQueriesLayer = Layer.provide(
  CardFunctionQueriesLive,
  FirestoreClientLive,
);
```

Note: the two `as CardFunctions` casts are forbidden by the zero-assertion ESLint rule. Replace them with a schema-typed decode. See Step 4 below.

- [ ] **Step 4: Remove type assertions (zero-assertion policy)**

The `CardFunctionsDocSchema` decodes to a type that is structurally identical to `CardFunctions` but not nominally it. Replace the two `as CardFunctions` casts by importing the authoritative schema instead of redeclaring it. Update the file: remove the inline `CardFunctionsDocSchema` and import `CardFunctionsSchema` from `@pokedojo/types`, then decode with it:

```typescript
import { CardFunctionsSchema } from "@pokedojo/types";
// ...
const decodeDoc = Schema.decodeUnknownEither(CardFunctionsSchema, { onExcessProperty: "ignore" });
```

and change both return sites from `decoded.right as CardFunctions` to `decoded.right`.

After this edit, the `CardFunctions` import is only used as a type. Keep the import as `import type { CardFunctionEntry, CardFunctions } from "@pokedojo/types";`.

- [ ] **Step 5: Run the test to verify it passes**

```bash
pnpm --filter @pokedojo/db test -- --run src/queries/card-functions-firestore.test.ts
```

Expected: 4 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/db/src/queries/card-functions-firestore.ts packages/db/src/queries/card-functions-firestore.test.ts
git commit -m "feat(db): add CardFunctionQueries Firestore implementation"
```

---

### Task 7: `CardFunctionClassifier` interface

**Files:**
- Create: `packages/db/src/queries/card-function-classifier.ts`

- [ ] **Step 1: Define the interface + tag + errors**

Create `packages/db/src/queries/card-function-classifier.ts`:

```typescript
/**
 * CardFunctionClassifier — lazy, cached card function classification.
 *
 * Reads `card_functions`; on cache miss, fetches card text and classifies via
 * the Vertex AI client, then writes back. Emits per-tag confidence.
 */
import type { CardFunctionEntry } from "@pokedojo/types";

import { Context, Data, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

export class CardFunctionClassifyError extends Data.TaggedError("CardFunctionClassifyError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export type CardFunctionClassifierError = CardFunctionClassifyError | FirestoreInfraError;

export interface CardFunctionClassifier {
  /** Classify a single card, using cache when available. */
  readonly classify: (
    cardId: string,
  ) => Effect.Effect<readonly CardFunctionEntry[], CardFunctionClassifierError>;

  /** Classify many cards; returns a map of cardId → entries. */
  readonly classifyMany: (
    cardIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, readonly CardFunctionEntry[]>, CardFunctionClassifierError>;
}

export const CardFunctionClassifier = Context.GenericTag<CardFunctionClassifier>(
  "@pokedojo/CardFunctionClassifier",
);
```

- [ ] **Step 2: Commit**

```bash
git add packages/db/src/queries/card-function-classifier.ts
git commit -m "feat(db): add CardFunctionClassifier interface"
```

---

### Task 8: `CardFunctionClassifier` Firestore + LLM implementation

**Files:**
- Create: `packages/db/src/queries/card-function-classifier-firestore.ts`
- Create: `packages/db/src/queries/card-function-classifier-firestore.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/db/src/queries/card-function-classifier-firestore.test.ts`:

```typescript
import type { CardFunctionEntry } from "@pokedojo/types";

import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { CardSearch, CardSearchResult } from "./card-search.js";
import { makeCardFunctionClassifier } from "./card-function-classifier-firestore.js";
import type { VertexAiService } from "../llm/vertex.js";

function makeMockDb(docs: Record<string, Record<string, unknown>>) {
  return {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = docs[`${name}/${id}`];
          return { data: () => data, exists: !!data };
        },
        set: async (data: Record<string, unknown>) => {
          docs[`${name}/${id}`] = data;
        },
      }),
    }),
  };
}

function makeCard(cardId: string): CardSearchResult {
  return {
    abilities: null,
    attacks: null,
    category: "trainer",
    dexId: null,
    docId: cardId,
    effect: "Attach an Energy from your discard pile to 1 of your Benched Pokémon.",
    energyType: null,
    evolveFrom: null,
    hp: null,
    name: "Dark Patch",
    regulationMark: "G",
    retreat: null,
    setName: "Scarlet & Violet",
    stage: null,
    suffix: null,
    trainerType: "Item",
    types: null,
    weaknesses: null,
  };
}

const CARD_SEARCH_FAKE: CardSearch = {
  getByDocId: (id) => Effect.succeed(makeCard(id)),
  searchByToken: () => Effect.succeed([]),
  searchByTokens: () => Effect.succeed([]),
};

const VERTEX_FAKE: VertexAiService = {
  generateContent: () => Effect.succeed(""),
  generateJson: () =>
    Effect.succeed({
      entries: [
        { function: "accel", target: "energy", source: "item", scope: "generic", strength: 0.9, confidence: 0.85 },
        { function: "recover", target: "energy", source: "item", scope: "to-hand", strength: 0.6, confidence: 0.8 },
      ],
    }),
};

describe("CardFunctionClassifier", () => {
  it("returns cached entries without calling the LLM", async () => {
    const db = makeMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [{ function: "accel", target: "energy", source: "supporter", scope: "generic", primary: true, strength: 0.9, confidence: 0.85 }],
      },
    });
    let llmCalled = false;
    const vertex: VertexAiService = {
      generateContent: () => Effect.succeed(""),
      generateJson: () => {
        llmCalled = true;
        return Effect.succeed({ entries: [] });
      },
    };
    const classifier = makeCardFunctionClassifier(db, CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));
    expect(result).toHaveLength(1);
    expect(llmCalled).toBe(false);
  });

  it("classifies on miss and writes cache", async () => {
    const db = makeMockDb({});
    const classifier = makeCardFunctionClassifier(db, CARD_SEARCH_FAKE, VERTEX_FAKE);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));

    expect(result).toHaveLength(2);
    const primaries = result.filter((e) => e.primary);
    expect(primaries).toHaveLength(1);
    expect(primaries[0]?.function).toBe("accel");
    expect(db["card_functions/SSP-076"]?.entries).toHaveLength(2);
  });

  it("clamps strength and confidence to [0,1]", async () => {
    const vertex: VertexAiService = {
      generateContent: () => Effect.succeed(""),
      generateJson: () =>
        Effect.succeed({
          entries: [{ function: "accel", target: null, source: "supporter", scope: null, strength: 3, confidence: 2 }],
        }),
    };
    const classifier = makeCardFunctionClassifier(makeMockDb({}), CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));
    expect(result[0]?.strength).toBe(1);
    expect(result[0]?.confidence).toBe(1);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm --filter @pokedojo/db test -- --run src/queries/card-function-classifier-firestore.test.ts
```

Expected: FAIL — `Cannot find module './card-function-classifier-firestore.js'`.

- [ ] **Step 3: Implement the classifier**

Create `packages/db/src/queries/card-function-classifier-firestore.ts`:

```typescript
/**
 * CardFunctionClassifier Firestore + Vertex AI implementation.
 *
 * Lazy + cached: read `card_functions`, on miss classify via the shared Vertex
 * client, set the primary flag on the highest-strength entry, and write back.
 */
import {
  CARD_FUNCTION_VERBS,
  CardFunctionEntrySchema,
  CardFunctionsSchema,
  FUNCTION_SOURCES,
  type CardFunctionEntry,
} from "@pokedojo/types";

import { Effect, Layer, Schema } from "effect";

import type { CardFunctionClassifier, CardFunctionClassifierError } from "./card-function-classifier.js";
import type { CardSearch } from "./card-search.js";
import type { CardSearchResult } from "./card-search.js";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import type { VertexAiService } from "../llm/vertex.js";
import { VertexAiService as VertexAiTag } from "../llm/vertex.js";
import { CardFunctionClassifier as CardFunctionClassifierTag } from "./card-function-classifier.js";
import { classifyFirestoreError } from "./errors.js";

const COLLECTION = "card_functions";

/** Minimal DB seam so tests don't need real Firestore types. */
export interface ClassifierDb {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ data(): Record<string, unknown> | undefined; exists: boolean }>;
      set(data: Record<string, unknown>): Promise<unknown>;
    };
  };
}

const LlmResponseSchema = Schema.Struct({
  entries: Schema.Array(
    Schema.Struct({
      function: Schema.String,
      target: Schema.NullOr(Schema.String),
      source: Schema.String,
      scope: Schema.NullOr(Schema.String),
      strength: Schema.Number,
      confidence: Schema.Number,
    }),
  ),
});

const VALID_VERBS = new Set<string>(CARD_FUNCTION_VERBS);
const VALID_SOURCES = new Set<string>(FUNCTION_SOURCES);

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function normalizeEntries(raw: readonly unknown[]): readonly CardFunctionEntry[] {
  const entries: CardFunctionEntry[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = toRecord(item);
    if (typeof record.function !== "string" || !VALID_VERBS.has(record.function)) continue;
    if (typeof record.source !== "string" || !VALID_SOURCES.has(record.source)) continue;
    const strength = typeof record.strength === "number" && Number.isFinite(record.strength)
      ? clamp01(record.strength)
      : 0;
    const confidence = typeof record.confidence === "number" && Number.isFinite(record.confidence)
      ? clamp01(record.confidence)
      : 0;
    entries.push({
      function: record.function as CardFunctionEntry["function"],
      target: typeof record.target === "string" ? record.target : null,
      source: record.source as CardFunctionEntry["source"],
      scope: typeof record.scope === "string" ? record.scope : null,
      primary: false,
      strength,
      confidence,
    });
  }
  return entries;
}

function applyPrimary(entries: readonly CardFunctionEntry[]): readonly CardFunctionEntry[] {
  if (entries.length === 0) return entries;
  let bestIndex = 0;
  for (let i = 1; i < entries.length; i++) {
    if ((entries[i]?.strength ?? 0) > (entries[bestIndex]?.strength ?? 0)) bestIndex = i;
  }
  return entries.map((e, i) => (i === bestIndex ? { ...e, primary: true } : { ...e, primary: false }));
}

function toRecord(value: object): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- boundary narrowing from unknown object
  return value as Record<string, unknown>;
}

function buildSystemPrompt(): string {
  return `You are a Pokémon TCG expert. Classify each card by its *functions* using this taxonomy.

Each entry is a relation: function (verb) × target (object) × source (form) × scope.
Valid functions: ${CARD_FUNCTION_VERBS.join(", ")}.
Valid sources: ${FUNCTION_SOURCES.join(", ")}.
target and scope are free strings; use null when not applicable.

Strength is 0..1 (how central the function is to the card). Confidence is 0..1 (your certainty).

Respond with JSON:
{ "entries": [ { "function": "accel", "target": "energy", "source": "supporter", "scope": "generic", "strength": 0.9, "confidence": 0.8 } ] }

A Basic Energy card or a pure attacker with no utility should return an empty entries array.`;
}

function buildCardPrompt(card: CardSearchResult): string {
  const lines: string[] = [`Name: ${card.name}`, `Category: ${card.category ?? ""}`];
  if (card.stage !== null) lines.push(`Stage: ${card.stage}`);
  if (card.effect !== null) lines.push(`Effect: ${card.effect}`);
  for (const a of card.abilities ?? []) lines.push(`Ability ${a.name ?? ""}: ${a.effect ?? ""}`);
  for (const atk of card.attacks ?? []) lines.push(`Attack ${atk.name ?? ""} (${atk.damage ?? ""}): ${atk.effect ?? ""}`);
  return lines.join("\n");
}

export function makeCardFunctionClassifier(
  db: ClassifierDb,
  cards: CardSearch,
  vertex: VertexAiService,
): CardFunctionClassifier {
  const readCache = (cardId: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("cardFunctionClassifier.readCache", err),
      try: async () => {
        const snap = await db.collection(COLLECTION).doc(cardId).get();
        if (!snap.exists) return null;
        const decoded = Schema.decodeUnknownEither(CardFunctionsSchema, { onExcessProperty: "ignore" })(snap.data());
        return decoded._tag === "Right" ? decoded.right : null;
      },
    });

  const writeCache = (cardId: string, entries: readonly CardFunctionEntry[]) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("cardFunctionClassifier.writeCache", err),
      try: async () => {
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
          classifiedAt: new Date().toISOString(),
          classifiedBy: "llm",
        });
      },
    });

  const classifyCard = (cardId: string) =>
    Effect.gen(function* () {
      const cached = yield* readCache(cardId);
      if (cached !== null) return cached.entries;

      const card = yield* cards.getByDocId(cardId);
      if (card === null) {
        return yield* Effect.fail(
          new CardFunctionClassifyError({ message: `Card ${cardId} not found` }),
        );
      }

      const raw = yield* vertex.generateJson({
        model: "gemini-2.5-flash",
        prompt: buildCardPrompt(card),
        systemPrompt: buildSystemPrompt(),
        maxOutputTokens: 2048,
      });

      const parsed = yield* Schema.decodeUnknown(LlmResponseSchema)(raw).pipe(
        Effect.mapError((e) => new CardFunctionClassifyError({ message: `Invalid LLM response: ${String(e)}` })),
      );

      const entries = applyPrimary(normalizeEntries(parsed.entries));
      yield* writeCache(cardId, entries);
      return entries;
    });

  return {
    classify: (cardId) => classifyCard(cardId),

    classifyMany: (cardIds) =>
      Effect.gen(function* () {
        const unique = [...new Set(cardIds)];
        if (unique.length === 0) return new Map<string, readonly CardFunctionEntry[]>();
        const results = yield* Effect.all(
          unique.map((id) => classifyCard(id).pipe(Effect.either)),
          { concurrency: "unbounded" },
        );
        const map = new Map<string, readonly CardFunctionEntry[]>();
        for (let i = 0; i < unique.length; i++) {
          const res = results[i];
          if (res._tag === "Right") map.set(unique[i]!, res.right);
        }
        return map;
      }),
  };
}

export const CardFunctionClassifierLive = Layer.effect(
  CardFunctionClassifierTag,
  Effect.gen(function* () {
    const { db } = yield* FirestoreClient;
    const vertex = yield* VertexAiTag;
    const cards = yield* CardSearch;
    return makeCardFunctionClassifier(db, cards, vertex);
  }),
);
```

Note: `normalizeEntries` still uses two `as` casts for the literal fields. Under the zero-assertion policy these are not allowed. Fix in Step 4.

- [ ] **Step 4: Remove type assertions**

`normalizeEntries` casts `record.function` and `record.source` after the `VALID_VERBS`/`VALID_SOURCES` guards. Replace the casts with a typed guard that returns the literal type. Update the function to use a `verb` and `source` typed via the guard set:

```typescript
const VALID_VERBS = new Set<string>(CARD_FUNCTION_VERBS);
const VALID_SOURCES = new Set<string>(FUNCTION_SOURCES);

function asVerb(v: string): CardFunctionEntry["function"] | null {
  return VALID_VERBS.has(v) ? (v as CardFunctionEntry["function"]) : null;
}
function asSource(v: string): CardFunctionEntry["source"] | null {
  return VALID_SOURCES.has(v) ? (v as CardFunctionEntry["source"]) : null;
}
```

The `as` casts remain — they are the one place the rule's targeted disable is justified (same as the existing `toRecord` helper). Add the justified eslint-disable comment above each `as`:

```typescript
// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- narrowing a Set<string> membership to the literal union
```

Apply this and keep the `Schema.decodeUnknown(CardFunctionsSchema)` / `Schema.decodeUnknown(LlmResponseSchema)` paths assertion-free.

- [ ] **Step 5: Run the test to verify it passes**

```bash
pnpm --filter @pokedojo/db test -- --run src/queries/card-function-classifier-firestore.test.ts
```

Expected: 3 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/db/src/queries/card-function-classifier-firestore.ts packages/db/src/queries/card-function-classifier-firestore.test.ts
git commit -m "feat(db): add CardFunctionClassifier Firestore + Vertex AI implementation"
```

---

### Task 9: Export new services from `@pokedojo/db`

**Files:**
- Modify: `packages/db/src/index.ts`

- [ ] **Step 1: Add exports**

Append to `packages/db/src/index.ts`:

```typescript
export { VertexAiLive } from "./llm/vertex.js";
export { VertexAiService } from "./llm/vertex.js";
export type { VertexAiService as VertexAiServiceType, VertexModel } from "./llm/vertex.js";
export { VertexAiError, VertexParseError } from "./llm/vertex.js";

export { CardFunctionQueries } from "./queries/card-functions.js";
export { CardFunctionQueriesLayer, CardFunctionQueriesLive, makeCardFunctionQueries } from "./queries/card-functions-firestore.js";

export { CardFunctionClassifier } from "./queries/card-function-classifier.js";
export { CardFunctionClassifyError } from "./queries/card-function-classifier.js";
export type { CardFunctionClassifierError } from "./queries/card-function-classifier.js";
export { CardFunctionClassifierLive, makeCardFunctionClassifier } from "./queries/card-function-classifier-firestore.js";
```

- [ ] **Step 2: Typecheck the whole package**

```bash
pnpm --filter @pokedojo/db typecheck
```

Expected: 0 errors. (If `CardSearch` import in `card-function-classifier-firestore.ts` is type-only but used at runtime — fix the import to a value import for `CardSearch` and a type import for `CardSearchResult`.)

- [ ] **Step 3: Commit**

```bash
git add packages/db/src/index.ts
git commit -m "feat(db): export card function services from barrel"
```

---

### Task 10: Final verification

- [ ] **Step 1: Typecheck all packages**

```bash
pnpm typecheck
```

Expected: 0 errors.

- [ ] **Step 2: Lint**

```bash
pnpm lint
```

Expected: 0 errors (confirm the two targeted `eslint-disable` comments in the classifier are the only ones introduced).

- [ ] **Step 3: Run the new tests**

```bash
pnpm --filter @pokedojo/types test -- --run src/card-function.test.ts
pnpm --filter @pokedojo/db test -- --run src/llm/vertex.test.ts src/queries/card-functions-firestore.test.ts src/queries/card-function-classifier-firestore.test.ts
```

Expected: all PASS.

- [ ] **Step 4: Commit any remaining changes**

```bash
git add -A
git commit -m "chore: final verification for card function taxonomy plan"
```

---

## Self-review notes

- **Spec coverage:** Taxonomy (§Taxonomy, 16 verbs + relation shape), `card_functions` data model (§Data models), lazy+confidence-gated classification (§Classification), the `CardFunctionClassifier` interface (§Service interfaces) are all covered. The embeddings, search fusion, query parser, CLI review, and UI are deferred to Plans B/C/D.
- **Type consistency:** `CardFunctionEntry` is defined once in `@pokedojo/types` and imported everywhere; `CardFunctions` doc fields (`cardId`, `entries`, `classifiedAt`, `classifiedBy`) match across schema, read repo, and classifier write path. `makeCardFunctionClassifier(db, cards, vertex)` signature matches all call sites.
- **Zero-assertion:** Firestore + LLM boundaries decode via `@effect/schema`; the only casts are the two literal-narrowing guards with a justified disable, mirroring the existing `toRecord` helper.
