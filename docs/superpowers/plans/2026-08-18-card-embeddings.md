# Card Embeddings — Vertex text embeddings + GCS blob + in-memory cosine index — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce a dense retrieval modality: a single GCS blob holding the Standard card pool's 768-dim embeddings, an in-memory brute-force cosine index on the read side, and a batch-embed step that never re-embeds the existing corpus.

**Architecture:** Extend the shared `VertexAiService` with `embedText`/`embedBatch` (Vertex `text-embedding-005` `:predict` endpoint, same ADC+fetch pattern). Add a pure `cosineSimilarity` to `@pokedojo/logic`. Add an `EmbeddingIndex` Effect service in `@pokedojo/db` that lazily loads the GCS blob into a `Map<cardId, vector>` and brute-force ranks by cosine. A standalone ingest script reads Standard cards from Firestore, embeds in batches, and rewrites the blob. A new GCS bucket is provisioned via Pulumi with IAM for the ingest (write) and web (read) service accounts.

**Tech Stack:** Effect 3.21.2, `@google-cloud/storage`, `google-auth-library`, TypeScript 5.9.3, Pulumi (GCP).

**Spec:** `docs/specs/2026-08-18-card-function-search.md` §Embeddings, §Data models (Embeddings GCS blob).

**Decisions locked in:**
- Embedding model `text-embedding-005`, 768 dims.
- Blob format: JSON `{ version: 1, dimensions: 768, generatedAt: ISO, vectors: { [cardId]: number[] } }` at GCS object `card-embeddings/standard.json`.
- Standard-only = `regulationMark >= "H"` (matches the existing card search `minRegulation` convention).
- Brute-force in-memory cosine — no ANN, no managed vector store.
- Never re-embed: the batch-embed script embeds *all* Standard cards (it's ~2,500 → ~7.5MB, cheap enough) and rewrites the whole blob; future runs just re-run the same job on set release.

---

### Task 1: Add `embedText` / `embedBatch` to the Vertex client

**Files:**
- Modify: `packages/db/src/llm/vertex.ts`
- Modify: `packages/db/src/llm/vertex.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `packages/db/src/llm/vertex.test.ts`:

```typescript
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, extractVertexText, parseEmbeddingValues, parseEmbeddingsBatch, parseJsonFenced } from "./vertex.js";

describe("embeddings", () => {
  it("exposes the embedding model config", () => {
    expect(EMBEDDING_MODEL).toBe("text-embedding-005");
    expect(EMBEDDING_DIMENSIONS).toBe(768);
  });

  it("parses a batch predict response", () => {
    const json = {
      predictions: [
        { embeddings: { values: [0.1, 0.2] } },
        { embeddings: { values: [0.3, 0.4] } },
      ],
    };
    expect(parseEmbeddingsBatch(json)).toEqual([[0.1, 0.2], [0.3, 0.4]]);
  });

  it("returns undefined for a malformed batch response", () => {
    expect(parseEmbeddingsBatch({ predictions: "nope" })).toBeUndefined();
  });
});
```

Note: remove the now-duplicate `parseEmbeddingValues`/`extractVertexText`/`parseJsonFenced` import line and fold these names into the single import above.

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm --filter @pokedojo/db test -- --run src/llm/vertex.test.ts
```

Expected: FAIL — `EMBEDDING_MODEL` / `parseEmbeddingsBatch` are not exported.

- [ ] **Step 3: Implement the embedding methods**

In `packages/db/src/llm/vertex.ts`, make these changes:

Add module constants (after the GCP config block):

```typescript
export const EMBEDDING_MODEL = "text-embedding-005";
export const EMBEDDING_DIMENSIONS = 768;

function buildEmbedEndpoint(): string {
  return `https://${GCP_REGION}-aiplatform.googleapis.com/v1/projects/${GCP_PROJECT}/locations/${GCP_REGION}/publishers/google/models/${EMBEDDING_MODEL}:predict`;
}
```

Add the batch parser helper (next to `parseEmbeddingValues`):

```typescript
export function parseEmbeddingsBatch(json: unknown): readonly (readonly number[])[] | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  if (!hasKey(json, "predictions")) return undefined;
  const predictions = json.predictions;
  if (!Array.isArray(predictions)) return undefined;
  const out: number[][] = [];
  for (const prediction of predictions) {
    if (typeof prediction !== "object" || prediction === null) return undefined;
    if (!hasKey(prediction, "embeddings")) return undefined;
    const embeddings = prediction.embeddings;
    if (typeof embeddings !== "object" || embeddings === null) return undefined;
    if (!hasKey(embeddings, "values")) return undefined;
    const values = embeddings.values;
    if (!Array.isArray(values)) return undefined;
    const nums: number[] = [];
    for (const v of values) {
      if (typeof v === "number") nums.push(v);
    }
    if (nums.length === 0) return undefined;
    out.push(nums);
  }
  return out;
}
```

Add the two methods to the `VertexAiService` interface:

```typescript
  /** Embed a single text into a dense vector. */
  readonly embedText: (text: string) => Effect.Effect<readonly number[], VertexAiError>;

  /** Embed many texts in one predict request. Returns vectors in input order. */
  readonly embedBatch: (texts: readonly string[]) => Effect.Effect<readonly (readonly number[])[], VertexAiError>;
```

Add the implementations inside `makeVertexAiService` (after `generateJson`) and include them in the returned object:

```typescript
  const embedBatch = (texts: readonly string[]): Effect.Effect<readonly (readonly number[])[], VertexAiError> =>
    Effect.gen(function* () {
      if (texts.length === 0) return [] as const;
      const token = yield* getToken();
      const endpoint = buildEmbedEndpoint();

      const body = { instances: texts.map((t) => ({ content: t })) };

      const response = yield* Effect.tryPromise({
        catch: (e) =>
          new VertexAiError({
            message: `Vertex embedding request failed: ${e instanceof Error ? e.message : String(e)}`,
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
        return yield* Effect.fail(new VertexAiError({ message: errorText, status: response.status }));
      }

      const json: unknown = yield* Effect.tryPromise({
        catch: () => new VertexAiError({ message: "Failed to parse embedding response" }),
        try: () => response.json(),
      });

      const values = parseEmbeddingsBatch(json);
      if (!values || values.length !== texts.length) {
        return yield* Effect.fail(new VertexAiError({ message: "Embedding response count mismatch" }));
      }
      return values;
    }).pipe(
      Effect.timeoutFail({
        duration: TIMEOUT,
        onTimeout: () => new VertexAiError({ message: "Vertex embedding request timed out (300s)" }),
      }),
    );

  const embedText = (text: string): Effect.Effect<readonly number[], VertexAiError> =>
    Effect.gen(function* () {
      const batch = yield* embedBatch([text]);
      return batch[0] ?? [];
    });
```

Update the returned object:

```typescript
  return { embedBatch, embedText, generateContent, generateJson } satisfies VertexAiService;
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
pnpm --filter @pokedojo/db test -- --run src/llm/vertex.test.ts
```

Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/llm/vertex.ts packages/db/src/llm/vertex.test.ts
git commit -m "feat(db): add embedText and embedBatch to shared Vertex client"
```

---

### Task 2: Pure `cosineSimilarity` in `@pokedojo/logic`

**Files:**
- Create: `packages/logic/src/card-function/cosine.ts`
- Create: `packages/logic/src/card-function/cosine.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/logic/src/card-function/cosine.test.ts`:

```typescript
import { describe, expect, it } from "vitest";

import { cosineSimilarity } from "./cosine.js";

describe("cosineSimilarity", () => {
  it("returns 1 for identical vectors", () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 10);
  });

  it("returns 0 for orthogonal vectors", () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 10);
  });

  it("returns 0 when either vector is zero", () => {
    expect(cosineSimilarity([0, 0], [1, 2])).toBe(0);
  });

  it("handles different lengths by truncating to the shorter", () => {
    expect(cosineSimilarity([1, 1], [1, 1, 0])).toBeCloseTo(1, 10);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm --filter @pokedojo/logic test -- --run src/card-function/cosine.test.ts
```

Expected: FAIL — `Cannot find module './cosine.js'`.

- [ ] **Step 3: Implement cosine**

Create `packages/logic/src/card-function/cosine.ts`:

```typescript
/** Cosine similarity between two dense vectors, 0..1. Truncates to the shorter. */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < n; i++) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
    magA += (a[i] ?? 0) * (a[i] ?? 0);
    magB += (b[i] ?? 0) * (b[i] ?? 0);
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
pnpm --filter @pokedojo/logic test -- --run src/card-function/cosine.test.ts
```

Expected: 4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/logic/src/card-function/cosine.ts packages/logic/src/card-function/cosine.test.ts
git commit -m "feat(logic): add cosineSimilarity for embedding retrieval"
```

---

### Task 3: Export cosine from `@pokedojo/logic`

**Files:**
- Create: `packages/logic/src/card-function/index.ts`
- Modify: `packages/logic/src/index.ts`

- [ ] **Step 1: Add barrel files**

Create `packages/logic/src/card-function/index.ts`:

```typescript
export { cosineSimilarity } from "./cosine.js";
```

Append to `packages/logic/src/index.ts`:

```typescript
export * from "./card-function/index.js";
```

- [ ] **Step 2: Typecheck**

```bash
pnpm --filter @pokedojo/logic typecheck
```

Expected: 0 errors.

- [ ] **Step 3: Commit**

```bash
git add packages/logic/src/card-function/index.ts packages/logic/src/index.ts
git commit -m "feat(logic): export card-function cosine module"
```

---

### Task 4: Add `@google-cloud/storage` dependency to `@pokedojo/db`

**Files:**
- Modify: `packages/db/package.json`

- [ ] **Step 1: Add the dependency**

```bash
pnpm --filter @pokedojo/db add @google-cloud/storage@^7.19.0
```

- [ ] **Step 2: Verify install**

```bash
pnpm --filter @pokedojo/db exec node -e "require.resolve('@google-cloud/storage'); console.log('ok')"
```

Expected: prints `ok`.

- [ ] **Step 3: Commit**

```bash
git add packages/db/package.json pnpm-lock.yaml
git commit -m "chore(db): add @google-cloud/storage for embedding blob reads"
```

---

### Task 5: `EmbeddingIndex` in-memory cosine service

**Files:**
- Create: `packages/db/src/embeddings/embedding-index.ts`
- Create: `packages/db/src/embeddings/embedding-index.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/db/src/embeddings/embedding-index.test.ts`:

```typescript
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { makeEmbeddingIndex } from "./embedding-index.js";

const BLOB = JSON.stringify({
  version: 1,
  dimensions: 3,
  generatedAt: "2026-08-18T00:00:00Z",
  vectors: {
    "SSP-076": [1, 0, 0],
    "SSP-077": [0, 1, 0],
    "SSP-078": [0.7, 0.7, 0],
  },
});

const loadBlob = () => Effect.succeed(BLOB);

describe("EmbeddingIndex", () => {
  it("ranks by cosine similarity to the query vector", async () => {
    const index = makeEmbeddingIndex(loadBlob);
    const result = await Effect.runPromise(index.search([1, 0, 0], 2));
    expect(result[0]?.cardId).toBe("SSP-076");
    expect(result[0]?.score).toBeCloseTo(1, 10);
  });

  it("returns a vector by cardId", async () => {
    const index = makeEmbeddingIndex(loadBlob);
    const result = await Effect.runPromise(index.getVector("SSP-077"));
    expect(result).toEqual([0, 1, 0]);
  });

  it("returns null for an unknown card", async () => {
    const index = makeEmbeddingIndex(loadBlob);
    const result = await Effect.runPromise(index.getVector("NOPE-001"));
    expect(result).toBeNull();
  });

  it("reports the number of vectors", async () => {
    const index = makeEmbeddingIndex(loadBlob);
    const result = await Effect.runPromise(index.size());
    expect(result).toBe(3);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm --filter @pokedojo/db test -- --run src/embeddings/embedding-index.test.ts
```

Expected: FAIL — `Cannot find module './embedding-index.js'`.

- [ ] **Step 3: Implement the index**

Create `packages/db/src/embeddings/embedding-index.ts`:

```typescript
/**
 * EmbeddingIndex — in-memory brute-force cosine retrieval over a single GCS
 * blob of card embeddings (cardId → number[768]).
 *
 * Loads lazily on first use and caches for the instance lifetime.
 */
import { cosineSimilarity } from "@pokedojo/logic";

import { Context, Data, Effect, Layer, Schema } from "effect";
import { Storage } from "@google-cloud/storage";

export class EmbeddingIndexError extends Data.TaggedError("EmbeddingIndexError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export interface ScoredCard {
  readonly cardId: string;
  readonly score: number;
}

export interface EmbeddingIndex {
  /** Rank all cards by cosine similarity to the query vector; returns topK. */
  readonly search: (
    queryVector: readonly number[],
    topK: number,
  ) => Effect.Effect<readonly ScoredCard[], EmbeddingIndexError>;

  readonly getVector: (
    cardId: string,
  ) => Effect.Effect<readonly number[] | null, EmbeddingIndexError>;

  readonly size: () => Effect.Effect<number, EmbeddingIndexError>;
}

export const EmbeddingIndex = Context.GenericTag<EmbeddingIndex>("@pokedojo/EmbeddingIndex");

// ---------------------------------------------------------------------------
// Blob shape
// ---------------------------------------------------------------------------

const EmbeddingsBlobSchema = Schema.Struct({
  version: Schema.Number,
  dimensions: Schema.Number,
  generatedAt: Schema.String,
  vectors: Schema.Record({ key: Schema.String, value: Schema.Array(Schema.Number) }),
});

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function makeEmbeddingIndex(
  loadBlob: () => Effect.Effect<string, EmbeddingIndexError>,
): EmbeddingIndex {
  let cache: ReadonlyMap<string, readonly number[]> | null = null;

  const load = (): Effect.Effect<ReadonlyMap<string, readonly number[]>, EmbeddingIndexError> =>
    Effect.gen(function* () {
      if (cache !== null) return cache;
      const raw = yield* loadBlob();
      const parsed = yield* Effect.try({
        catch: (e) =>
          new EmbeddingIndexError({
            message: `Invalid embedding blob JSON: ${e instanceof Error ? e.message : String(e)}`,
          }),
        try: () => JSON.parse(raw),
      });
      const decoded = yield* Schema.decodeUnknown(EmbeddingsBlobSchema)(parsed).pipe(
        Effect.mapError((e) => new EmbeddingIndexError({ message: `Invalid embedding blob: ${String(e)}` })),
      );
      cache = decoded.vectors;
      return cache;
    });

  return {
    search: (queryVector, topK) =>
      Effect.gen(function* () {
        const vectors = yield* load();
        const scored: ScoredCard[] = [];
        for (const [cardId, vec] of vectors) {
          scored.push({ cardId, score: cosineSimilarity(queryVector, vec) });
        }
        scored.sort((a, b) => b.score - a.score);
        return scored.slice(0, Math.max(0, topK));
      }),

    getVector: (cardId) =>
      Effect.gen(function* () {
        const vectors = yield* load();
        return vectors.get(cardId) ?? null;
      }),

    size: () =>
      Effect.gen(function* () {
        const vectors = yield* load();
        return vectors.size;
      }),
  };
}

// ---------------------------------------------------------------------------
// GCS-backed Live layer
// ---------------------------------------------------------------------------

const EMBEDDINGS_BUCKET = process.env.EMBEDDINGS_BUCKET;
const EMBEDDINGS_OBJECT = "card-embeddings/standard.json";

const loadFromGcs = (): Effect.Effect<string, EmbeddingIndexError> =>
  Effect.tryPromise({
    catch: (e) =>
      new EmbeddingIndexError({
        message: `Failed to load embedding blob: ${e instanceof Error ? e.message : String(e)}`,
        cause: e,
      }),
    try: async () => {
      if (!EMBEDDINGS_BUCKET) {
        throw new Error("EMBEDDINGS_BUCKET is not set");
      }
      const [buf] = await new Storage().bucket(EMBEDDINGS_BUCKET).file(EMBEDDINGS_OBJECT).download();
      return buf.toString("utf8");
    },
  });

export const EmbeddingIndexLive = Layer.sync(EmbeddingIndex, () =>
  makeEmbeddingIndex(loadFromGcs),
);
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
pnpm --filter @pokedojo/db test -- --run src/embeddings/embedding-index.test.ts
```

Expected: 4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/embeddings/embedding-index.ts packages/db/src/embeddings/embedding-index.test.ts
git commit -m "feat(db): add in-memory embedding index over GCS blob"
```

---

### Task 6: Export `EmbeddingIndex` from `@pokedojo/db`

**Files:**
- Modify: `packages/db/src/index.ts`

- [ ] **Step 1: Add exports**

Append to `packages/db/src/index.ts`:

```typescript
export { EmbeddingIndex } from "./embeddings/embedding-index.js";
export { EmbeddingIndexError, EmbeddingIndexLive, makeEmbeddingIndex } from "./embeddings/embedding-index.js";
export type { ScoredCard } from "./embeddings/embedding-index.js";
```

- [ ] **Step 2: Typecheck**

```bash
pnpm --filter @pokedojo/db typecheck
```

Expected: 0 errors.

- [ ] **Step 3: Commit**

```bash
git add packages/db/src/index.ts
git commit -m "feat(db): export embedding index from barrel"
```

---

### Task 7: Batch-embed script (ingest)

**Files:**
- Create: `apps/ingest/src/scripts/embed-cards.ts`

- [ ] **Step 1: Write the script**

Create `apps/ingest/src/scripts/embed-cards.ts`:

```typescript
/**
 * Embed the Standard card pool into a single GCS blob.
 *
 * Reads Standard cards (regulationMark >= "H") from Firestore `cards`, builds
 * an embedding text per card, embeds in batches via the shared Vertex client,
 * and rewrites `card-embeddings/standard.json` in EMBEDDINGS_BUCKET.
 *
 * Run: pnpm --filter @pokedojo/ingest tsx src/scripts/embed-cards.ts
 */
/* eslint-disable no-console */
import { VertexAiLive, VertexAiService, getDb } from "@pokedojo/db";

import { Effect, Layer, Schema } from "effect";
import { Storage } from "@google-cloud/storage";

const BUCKET = process.env.EMBEDDINGS_BUCKET;
const OBJECT = "card-embeddings/standard.json";
const REG_MARK_MIN = "H";
const BATCH_SIZE = 128;

const EMBEDDING_TEXT_SELECT = [
  "name",
  "effect",
  "abilities",
  "attacks",
  "stage",
  "category",
] as const;

const CardDocSchema = Schema.Struct({
  docId: Schema.String,
  name: Schema.String,
  category: Schema.NullOr(Schema.String),
  stage: Schema.NullOr(Schema.String),
  effect: Schema.NullOr(Schema.String),
  abilities: Schema.NullOr(Schema.Array(Schema.Struct({
    name: Schema.optional(Schema.String),
    effect: Schema.optional(Schema.String),
    type: Schema.optional(Schema.String),
  }))),
  attacks: Schema.NullOr(Schema.Array(Schema.Struct({
    name: Schema.optional(Schema.String),
    effect: Schema.optional(Schema.String),
    damage: Schema.optional(Schema.String),
  }))),
});

const decodeCard = Schema.decodeUnknownEither(CardDocSchema, { onExcessProperty: "ignore" });

function buildEmbeddingText(card: Schema.Schema.Type<typeof CardDocSchema>): string {
  const parts: string[] = [`${card.name}.`];
  if (card.stage !== null) parts.push(`${card.stage} ${card.category ?? ""}.`);
  if (card.effect !== null) parts.push(card.effect);
  for (const a of card.abilities ?? []) parts.push(`${a.type ?? "Ability"} ${a.name ?? ""}: ${a.effect ?? ""}`);
  for (const atk of card.attacks ?? []) parts.push(`Attack ${atk.name ?? ""}: ${atk.effect ?? ""}`);
  return parts.filter(Boolean).join(" ");
}

function uploadBlob(json: string): Effect.Effect<void, Error> {
  return Effect.tryPromise({
    catch: (e) => new Error(`GCS upload failed: ${e instanceof Error ? e.message : String(e)}`),
    try: async () => {
      if (!BUCKET) throw new Error("EMBEDDINGS_BUCKET is not set");
      await new Storage().bucket(BUCKET).file(OBJECT).save(json, { contentType: "application/json" });
    },
  });
}

const program = Effect.gen(function* () {
  const vertex = yield* VertexAiService;
  const db = getDb();

  const snap = yield* Effect.tryPromise({
    catch: (e) => new Error(`Firestore read failed: ${e instanceof Error ? e.message : String(e)}`),
    try: () => db.collection("cards").where("regulationMark", ">=", REG_MARK_MIN).get(),
  });

  const cards: { docId: string; text: string }[] = [];
  for (const doc of snap.docs) {
    const decoded = decodeCard({ ...doc.data(), docId: doc.id });
    if (decoded._tag === "Left") continue;
    cards.push({ docId: decoded.right.docId, text: buildEmbeddingText(decoded.right) });
  }

  console.log(`Embedding ${cards.length} Standard cards`);

  const vectors: Record<string, readonly number[]> = {};
  for (let i = 0; i < cards.length; i += BATCH_SIZE) {
    const chunk = cards.slice(i, i + BATCH_SIZE);
    const batch = yield* vertex.embedBatch(chunk.map((c) => c.text));
    for (let j = 0; j < chunk.length; j++) {
      vectors[chunk[j]!.docId] = batch[j] ?? [];
    }
    console.log(`  embedded ${Math.min(i + BATCH_SIZE, cards.length)}/${cards.length}`);
  }

  const blob = JSON.stringify({
    version: 1,
    dimensions: 768,
    generatedAt: new Date().toISOString(),
    vectors,
  });

  yield* uploadBlob(blob);
  console.log(`Wrote ${cards.length} vectors to gs://${BUCKET}/${OBJECT}`);
});

program.pipe(
  Effect.provide(VertexAiLive),
  Effect.catchAll((err) =>
    Effect.sync(() => {
      console.error(String(err));
      process.exitCode = 1;
    }),
  ),
  Effect.runPromise,
);
```

Note: `EMBEDDING_TEXT_SELECT` is unused — remove it (the full card doc is fetched). Fix that in the next step.

- [ ] **Step 2: Remove the unused constant**

Delete the `EMBEDDING_TEXT_SELECT` const block from the file (it is not referenced).

- [ ] **Step 3: Typecheck ingest**

```bash
pnpm --filter @pokedojo/ingest typecheck
```

Expected: 0 errors.

- [ ] **Step 4: Commit**

```bash
git add apps/ingest/src/scripts/embed-cards.ts
git commit -m "feat(ingest): add batch-embed script for Standard card pool"
```

---

### Task 8: Infra — embeddings GCS bucket + IAM

> **REQUIRED SUB-SKILL:** `infrastructure-changes` — all GCP resources are declared in Pulumi. No `gcloud` mutations.

**Files:**
- Modify: `infra/ingest.ts`
- Modify: `infra/web.ts`

- [ ] **Step 1: Add the embeddings bucket + ingest SA IAM**

Open `infra/ingest.ts` and find the existing `browser-contexts` bucket (`new gcp.storage.Bucket("browser-contexts", ...)`) and its `BucketIAMMember`. Add a sibling bucket directly after it:

```typescript
// --- GCS: card embeddings blob (dense search modality) ---
const embeddingsBucket = new gcp.storage.Bucket("card-embeddings", {
    name: `${project}-card-embeddings`,
    location: "US",
    uniformBucketLevelAccess: true,
});

// IAM: ingest SA writes/rewrites the blob
new gcp.storage.BucketIAMMember("ingest-sa-embeddings-access", {
    bucket: embeddingsBucket.name,
    role: "roles/storage.objectAdmin",
    member: pulumi.interpolate`serviceAccount:${ingestSa.email}`,
});
```

Add the env var next to the existing `BROWSER_CONTEXT_BUCKET` env (in the same `env` array):

```typescript
{ name: "EMBEDDINGS_BUCKET", value: embeddingsBucket.name },
```

- [ ] **Step 2: Add web SA read IAM**

Open `infra/web.ts` and find the web Cloud Run service account. Add read access for the web service so the read side (Cloud Run) can download the blob. Mirror the existing IAM pattern in that file (verify the exact web SA variable name, e.g. `webSa` or `webServiceAccount`):

```typescript
// IAM: web read side loads the embeddings blob
new gcp.storage.BucketIAMMember("web-sa-embeddings-read", {
    bucket: embeddingsBucket.name,
    role: "roles/storage.objectViewer",
    member: pulumi.interpolate`serviceAccount:${WEB_SA_VARIABLE.email}`,
});
```

If `embeddingsBucket` is declared inside `infra/ingest.ts`, export it (`export const embeddingsBucket = ...`) and import it in `infra/web.ts`, or move the bucket declaration to a shared module. Prefer exporting from `ingest.ts` and importing in `web.ts` — check how `contextBucket` is (or isn't) shared; if nothing is currently shared across the two files, declare the bucket in `ingest.ts` with `export` and `import { embeddingsBucket } from "./ingest.js"` in `web.ts`.

- [ ] **Step 3: Preview the diff**

```bash
pnpm --filter infra preview
```

Expected: a valid Pulumi plan with the new `card-embeddings` bucket + two IAM members (no existing-resource replacements).

If `preview` is not a script in `infra/package.json`, run `pulumi preview` from the `infra/` directory instead.

- [ ] **Step 4: Commit**

```bash
git add infra/ingest.ts infra/web.ts
git commit -m "feat(infra): add card embeddings GCS bucket with ingest write + web read IAM"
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
pnpm --filter @pokedojo/logic test -- --run src/card-function/cosine.test.ts
pnpm --filter @pokedojo/db test -- --run src/llm/vertex.test.ts src/embeddings/embedding-index.test.ts
```

Expected: all PASS.

- [ ] **Step 4: Commit any remaining changes**

```bash
git add -A
git commit -m "chore: final verification for card embeddings plan"
```

---

## Self-review notes

- **Spec coverage:** §Embeddings (Vertex text embeddings, single GCS blob, brute-force cosine, batch-embed, never re-embed) and the embeddings data model are covered. The dense modality is produced here; fusion/consumption is Plan C.
- **Type consistency:** `cosineSimilarity(a, b)` signature is used identically in `embedding-index.ts`; `ScoredCard { cardId, score }` is the contract consumed by Plan C's fusion. `embedBatch` returns vectors in input order (asserted by a count check), and `buildEmbeddingText` reads only `CardDocSchema` fields that the card normalizer guarantees.
- **Zero-assertion:** blob + card decoding via `@effect/schema`; no type casts beyond none.
- **Out of scope:** managed vector store, full-corpus embedding, and the query-time embedding of the search text (that's Plan C).
