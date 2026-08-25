# Card Function Search — Latency Pass + Future-Proof `searchWithin` — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cut `/toolbelt/card-search` latency (Vertex + Firestore round-trips dominate) by caching query parse + embedding results and parallelizing the post-parse retrieval fan-out, while adding a `searchWithin` method to `EmbeddingIndex` so future attribute filters can rank a subset without a rewrite.

**Architecture:** Three changes, all in `@pokedojo/db`. (1) Extend the `EmbeddingIndex` interface with `searchWithin(queryVector, candidateIds, topK)` — the seam that "filters later" will build on. (2) Memoize `parser.parse` and `vertex.embedText` (both pure functions of their input text) in `makeCardFunctionSearch`, caching successes only so transient Vertex failures retry. (3) Reflow `makeCardFunctionSearch.search` into two parallel `Effect.all` phases so the independent Firestore + Vertex calls run concurrently instead of serially. No storage, blob-format, or infra changes; no new dependency.

**Tech Stack:** Effect 3.21.2, TypeScript 5.9.3, Vitest 4, `@pokedojo/logic` (pure), `@pokedojo/db` (Effect services).

---

## File Structure

- `packages/db/src/embeddings/embedding-index.ts` — **Modify**: add `searchWithin` to the `EmbeddingIndex` interface and to the `makeEmbeddingIndex` factory return value.
- `packages/db/src/embeddings/embedding-index.test.ts` — **Test**: add `searchWithin` unit tests.
- `packages/db/src/queries/card-function-search-live.ts` — **Modify**: add parse/embed caches, wrap the two call sites, reflow `search` into parallel phases.
- `packages/db/src/queries/card-function-search-live.test.ts` — **Test**: add the cache call-count test; add `searchWithin` to the three `EmbeddingIndex` object-literal fakes (required by the interface change).

No changes to `apps/web`, `apps/ingest`, `packages/logic`, or `infra`.

---

## Task 1: `searchWithin` on `EmbeddingIndex`

Add a subset-ranking method so future filters ("rank only these cards by cosine") are a call-site change, not an interface/storage rewrite.

**Files:**
- Modify: `packages/db/src/embeddings/embedding-index.ts`
- Test: `packages/db/src/embeddings/embedding-index.test.ts`
- Modify: `packages/db/src/queries/card-function-search-live.test.ts` (fix the 3 fakes)

- [ ] **Step 1: Write the failing tests**

Append to `packages/db/src/embeddings/embedding-index.test.ts`, inside the existing `describe("EmbeddingIndex", ...)` block (after the "loads the blob only once" test):

```ts
  it("ranks only within the given candidate ids", async () => {
    const index = makeEmbeddingIndex(loadBlob);
    const result = await Effect.runPromise(
      index.searchWithin([0.7, 0.7, 0], ["SSP-078", "SSP-077"], 10),
    );
    // [0.7,0.7,0] is SSP-078 itself (cos 1.0), then SSP-077 (~0.707); SSP-076 is excluded.
    expect(result.map((r) => r.cardId)).toEqual(["SSP-078", "SSP-077"]);
  });

  it("skips candidate ids not present in the index", async () => {
    const index = makeEmbeddingIndex(loadBlob);
    const result = await Effect.runPromise(
      index.searchWithin([1, 0, 0], ["NOPE-001", "SSP-076"], 10),
    );
    expect(result.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @pokedojo/db test src/embeddings/embedding-index.test.ts`
Expected: FAIL — `TypeError: index.searchWithin is not a function` (plus a TypeScript error `Property 'searchWithin' does not exist on type 'EmbeddingIndex'` at typecheck).

- [ ] **Step 3: Add the interface method**

In `packages/db/src/embeddings/embedding-index.ts`, add to the `EmbeddingIndex` interface, immediately after the `search` member (currently line 20):

```ts
  /** Rank only `candidateIds` by cosine similarity to the query vector; returns topK. */
  readonly searchWithin: (
    queryVector: readonly number[],
    candidateIds: readonly string[],
    topK: number,
  ) => Effect.Effect<readonly ScoredCard[], EmbeddingIndexError>;
```

- [ ] **Step 4: Implement `searchWithin`**

In the same file, add to the object returned by `makeEmbeddingIndex`, immediately after the `search` member (currently ends line 98):

```ts
    searchWithin: (queryVector, candidateIds, topK) =>
      Effect.gen(function* () {
        const vectors = yield* load();
        const scored: ScoredCard[] = [];
        for (const cardId of candidateIds) {
          const vec = vectors.get(cardId);
          if (vec === undefined) continue;
          scored.push({ cardId, score: cosineSimilarity(queryVector, vec) });
        }
        scored.sort((a, b) => b.score - a.score);
        return scored.slice(0, Math.max(0, topK));
      }),
```

- [ ] **Step 5: Fix the three `EmbeddingIndex` object-literal fakes**

The interface change breaks the hand-written fakes in `packages/db/src/queries/card-function-search-live.test.ts`. Add `searchWithin` to each:

`INDEX` (currently line 59):

```ts
const INDEX: EmbeddingIndex = {
  getVector: () => Effect.succeed(null),
  search: () => Effect.succeed([{ cardId: "SSP-200", score: 0.9 }, { cardId: "SSP-076", score: 0.6 }]),
  searchWithin: () => Effect.succeed([]),
  size: () => Effect.succeed(2),
};
```

`failingIndex` (currently line 156):

```ts
    const failingIndex: EmbeddingIndex = {
      getVector: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
      search: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
      searchWithin: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
      size: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
    };
```

`index` (currently line 292):

```ts
    const index: EmbeddingIndex = {
      getVector: () => Effect.succeed(null),
      search: () => Effect.succeed([]),
      searchWithin: () => Effect.succeed([]),
      size: () => Effect.succeed(0),
    };
```

- [ ] **Step 6: Run the tests and verify they pass**

Run: `pnpm --filter @pokedojo/db test src/embeddings/embedding-index.test.ts src/queries/card-function-search-live.test.ts`
Expected: PASS (all `EmbeddingIndex` and `CardFunctionSearch` tests green).

- [ ] **Step 7: Commit**

```bash
git add packages/db/src/embeddings/embedding-index.ts packages/db/src/embeddings/embedding-index.test.ts packages/db/src/queries/card-function-search-live.test.ts
git commit -m "feat(db): add searchWithin to EmbeddingIndex for subset ranking"
```

---

## Task 2: Cache query parse + embedding results

`parser.parse` (Gemini `generateJson`) and `vertex.embedText` are pure functions of their input text. Memoize them per `makeCardFunctionSearch` instance so repeat queries skip the Vertex round-trips. Cache **successes only** — a transient Vertex failure retries on the next call instead of being frozen.

**Files:**
- Modify: `packages/db/src/queries/card-function-search-live.ts`
- Test: `packages/db/src/queries/card-function-search-live.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `packages/db/src/queries/card-function-search-live.test.ts`, inside `describe("CardFunctionSearch", ...)`:

```ts
  it("caches the parser and embedding across identical queries", async () => {
    let parseCalls = 0;
    let embedCalls = 0;
    const parser: CardFunctionQueryParser = {
      parse: (text) => {
        parseCalls += 1;
        return Effect.succeed({ attributes: {}, freeTextForVector: text, functions: [{ function: "heal" }], tilt: "structured" });
      },
    };
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => {
        embedCalls += 1;
        return Effect.succeed([1, 0, 0]);
      },
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed({}),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions: FUNCTIONS, index: INDEX, parser, profiles: PROFILES, repository: REPOSITORY, vertex,
    });

    await Effect.runPromise(search.search({ text: "what heals damage" }));
    await Effect.runPromise(search.search({ text: "what heals damage" }));

    expect(parseCalls).toBe(1);
    expect(embedCalls).toBe(1);
  });
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter @pokedojo/db test src/queries/card-function-search-live.test.ts -t "caches the parser"`
Expected: FAIL — `expect(parseCalls).toBe(1)` receives `2` (both calls currently hit `parser.parse`/`vertex.embedText` directly).

- [ ] **Step 3: Add the cache helpers**

In `packages/db/src/queries/card-function-search-live.ts`, inside `makeCardFunctionSearch`, add the caches and helpers after the `getPlayRates` declaration (currently ends line 116) and before the `return {`:

```ts
  // Query-level caches: parser.parse (Gemini generateJson) and vertex.embedText
  // are pure functions of their input text, so repeat queries reuse the cached
  // result instead of re-paying the round trip. Only successes are cached — a
  // transient Vertex failure retries on the next call. Bounded by FIFO eviction.
  const QUERY_CACHE_MAX = 1000;
  const parseCache = new Map<string, ParsedCardFunctionQuery>();
  const embedCache = new Map<string, readonly number[]>();

  const cacheSet = <K, V>(cache: Map<K, V>, key: K, value: V): void => {
    if (cache.size >= QUERY_CACHE_MAX) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(key, value);
  };

  const cachedParse = (text: string) =>
    Effect.gen(function* () {
      const hit = parseCache.get(text);
      if (hit !== undefined) return hit;
      const result = yield* parser.parse(text);
      cacheSet(parseCache, text, result);
      return result;
    });

  const cachedEmbed = (text: string) =>
    Effect.gen(function* () {
      const hit = embedCache.get(text);
      if (hit !== undefined) return hit;
      const result = yield* vertex.embedText(text);
      cacheSet(embedCache, text, result);
      return result;
    });
```

- [ ] **Step 4: Route the two call sites through the caches**

In the `search` method of the same file:

Change `yield* parser.parse(query.text).pipe(Effect.either)` (currently line 127) to:

```ts
          const attempt = yield* cachedParse(query.text).pipe(Effect.either);
```

Change `const vec = yield* vertex.embedText(freeText);` (currently line 157) to:

```ts
            const vec = yield* cachedEmbed(freeText);
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm --filter @pokedojo/db test src/queries/card-function-search-live.test.ts -t "caches the parser"`
Expected: PASS.

- [ ] **Step 6: Run the full db test suite**

Run: `pnpm --filter @pokedojo/db test`
Expected: PASS (no regressions — the cache preserves existing behavior).

- [ ] **Step 7: Commit**

```bash
git add packages/db/src/queries/card-function-search-live.ts packages/db/src/queries/card-function-search-live.test.ts
git commit -m "refactor(db): cache query parse and embedding results in card function search"
```

---

## Task 3: Parallelize the post-parse retrieval fan-out

Reflow `search` so the independent retrieval + lookups run concurrently. This is a behavior-preserving refactor: the existing test suite (16+ cases plus the integration test) is the regression harness. `Effect.all` over a heterogeneous tuple unions error types, so the outer `Effect.mapError` to `CardFunctionSearchError` still applies.

**Files:**
- Modify: `packages/db/src/queries/card-function-search-live.ts`

- [ ] **Step 1: Replace the `search` method body**

Replace the entire `search` method (currently `card-function-search-live.ts:118-249`) with this version. Note the two `Effect.all` phases; the rest of the scoring/ranking logic is unchanged:

```ts
    search: (query) =>
      Effect.gen(function* () {
        const limit = query.limit ?? 20;

        let parsed: null | ParsedCardFunctionQuery = null;
        if (query.text) {
          const attempt = yield* cachedParse(query.text).pipe(Effect.either);
          parsed = attempt._tag === "Right" ? attempt.right : null;
        }

        const qFunctions = query.functions ?? parsed?.functions ?? [];
        const qAttrs: CardFunctionQueryAttributes = { ...(query.attributes ?? {}), ...(parsed?.attributes ?? {}) };
        const rawFree = parsed?.freeTextForVector ?? query.text ?? "";
        const freeText = rawFree.trim() === "" ? (query.text ?? "") : rawFree;
        const weights = weightsForTilt(parsed?.tilt ?? "none");
        const tokens = tokenize(freeText);

        yield* Effect.logDebug(
          `cardSearch parsed: functions=[${qFunctions.map((f) => f.function).join(", ")}] freeText="${freeText}" tilt=${parsed?.tilt ?? "none"} attrs=${JSON.stringify(qAttrs)}`,
        );

        // Phase 1 — independent retrieval + lookups run in parallel: structured
        // (findByFunction), sparse (searchByTokens), dense (embed + index), the
        // cached legality/play-rate sets, and (when requested) usage profiles.
        const [functionIdSets, sparseCards, denseScored, legalNames, playRates, allProfiles] =
          yield* Effect.all(
            [
              Effect.all(qFunctions.map((f) => functions.findByFunction(f.function, DENSE_TOPK))),
              tokens.length > 0
                ? cards.searchByTokens(tokens, { limit: DENSE_TOPK })
                : Effect.succeed<readonly CardSearchResult[]>([]),
              freeText !== ""
                ? Effect.gen(function* () {
                    const vec = yield* cachedEmbed(freeText);
                    const attempt = yield* index.search(vec, DENSE_TOPK).pipe(Effect.either);
                    return attempt._tag === "Right" ? attempt.right : [];
                  }).pipe(Effect.catchAll(() => Effect.succeed<readonly ScoredCard[]>([])))
                : Effect.succeed<readonly ScoredCard[]>([]),
              getLegalNames(),
              getPlayRates(),
              query.usageArchetype ? profiles.listAll() : Effect.succeed<readonly ArchetypeProfileDoc[]>([]),
            ],
            { concurrency: "unbounded" },
          );

        const candidateIds = new Set<string>();
        for (const ids of functionIdSets) for (const id of ids) candidateIds.add(id);
        for (const c of sparseCards) candidateIds.add(c.docId);
        for (const s of denseScored) candidateIds.add(s.cardId);

        const ids = [...candidateIds].slice(0, MAX_CANDIDATES);

        yield* Effect.logDebug(
          `cardSearch modalities: dense=${denseScored.length > 0} sparse=${tokens.length > 0} structured=${qFunctions.length > 0} usage=${query.usageArchetype !== undefined} candidates=${ids.length}`,
        );

        // Phase 2 — materialize card docs and classifications in parallel.
        const [cardDocs, entriesByCard] = yield* Effect.all([
          Effect.all(ids.map((id) => cards.getByDocId(id)), { concurrency: "unbounded" }),
          functions.getForCards(ids),
        ]);

        const denseMap = new Map(denseScored.map((s) => [s.cardId, s.score]));
        const scored: ScoredCandidate[] = [];

        for (const card of cardDocs) {
          if (card === null) continue;
          if (!legalNames.has(card.name)) continue;
          if (card.regulationMark === null || card.regulationMark < "H") continue;
          if (query.evolveFrom !== undefined && card.evolveFrom !== query.evolveFrom) continue;
          if (query.dexId !== undefined && (!card.dexId?.includes(query.dexId))) continue;
          if (!matchesAttributes(card, qAttrs)) continue;

          const entries = entriesByCard.get(card.docId) ?? [];
          const matchedEntries = entries.filter((e) => qFunctions.some((f) => entryMatches(e, f.function, f.target)));

          if (qFunctions.length > 0 && matchedEntries.length === 0) continue;

          const matchedFnCount = qFunctions.filter((f) =>
            entries.some((e) => entryMatches(e, f.function, f.target)),
          ).length;
          const structured = qFunctions.length > 0 ? matchedFnCount / qFunctions.length : 1;
          const sparse = tokens.length > 0 ? sparseTokenScore(card.searchTokens, tokens) : undefined;
          const dense = denseMap.get(card.docId);
          const usage = usageBoost(card.name, allProfiles, query.usageArchetype);

          const score = fuseScore({ dense, sparse, structured, usage }, weights);
          const matchedStrength = matchedEntries.reduce((max, e) => Math.max(max, e.strength), 0);
          const playRate = playRates.get(card.name) ?? 0;

          scored.push({
            dense,
            matchedEntries,
            matchedStrength,
            result: {
              card: toCardFace(card),
              cardId: card.docId,
              category: card.category,
              matchedArchetypes: usage !== undefined ? [{ archetype: query.usageArchetype ?? "", inclusion: usage }] : [],
              matchedEntries,
              name: card.name,
              playRate,
              regulationMark: card.regulationMark,
              score,
              setName: card.setName,
              stage: card.stage,
              types: card.types,
            },
            score,
            sparse,
            usage,
          });
        }

        scored.sort((a, b) =>
          (b.score - a.score)
          || (b.result.playRate - a.result.playRate)
          || ((b.dense ?? -1) - (a.dense ?? -1))
          || ((b.sparse ?? -1) - (a.sparse ?? -1))
          || ((b.usage ?? -1) - (a.usage ?? -1))
          || (b.matchedStrength - a.matchedStrength)
          || compareRegMark(b.result.regulationMark, a.result.regulationMark),
        );

        return keepLatestPerName(scored.map((s) => s.result)).slice(0, limit);
      }).pipe(
        Effect.mapError((cause) =>
          new CardFunctionSearchError({
            cause,
            message: cause instanceof Error ? cause.message : String(cause),
          }),
        ),
      ),
```

Note: `query.dexId` in the filter loop is unchanged from the original; `matchesAttributes` handles the rest of the attribute filters. This refactor does **not** change filter semantics — it only reorders when the independent effects run.

- [ ] **Step 2: Run the full db test suite (unit + integration)**

Run: `pnpm --filter @pokedojo/db test`
Expected: PASS — all `card-function-search-live.test.ts` and `card-function-search.integration.test.ts` cases green (behavior preserved).

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @pokedojo/db typecheck`
Expected: 0 errors. (Confirms the heterogeneous `Effect.all` tuple unifies: `FirestoreInfraError | RepositoryError | never` all collapse into the outer `CardFunctionSearchError` map.)

- [ ] **Step 4: Lint**

Run: `pnpm --filter @pokedojo/db lint`
Expected: 0 errors. (The `ScoredCard` import stays used by the `Effect.succeed<readonly ScoredCard[]>([])` branch.)

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/queries/card-function-search-live.ts
git commit -m "refactor(db): parallelize card function search retrieval fan-out"
```

---

## Final Verification

- [ ] Run the full db package: `pnpm --filter @pokedojo/db test`
- [ ] Run the full db typecheck: `pnpm --filter @pokedojo/db typecheck`
- [ ] Run the full db lint: `pnpm --filter @pokedojo/db lint`
- [ ] Run the repo typecheck (optional, catches cross-package type drift): `pnpm typecheck`

Expected: all green.

---

## Explicitly Out of Scope (recorded to prevent re-litigation)

- **DuckDB / `vss`:** considered and rejected. Exact `array_cosine_distance` is still a brute-force scan (just C++), and the indexed path (`vss`/HNSW) is experimental, FLOAT32-only, in-memory-only (persistence behind an experimental flag), and approximate — for zero benefit at ~2,500 vectors. Recorded rationale: `docs/specs/2026-08-18-card-function-search.md:201`.
- **Managed vector store (Vertex Vector Search / AlloyDB):** rejected — brute-force is sub-millisecond at card scale; no paid store needed.
- **Blob warm-at-startup:** deferred. It only affects the first request after a cold start, touches the `EmbeddingIndexLive` layer lifecycle (risking the module-level singleton's cross-request cache), and is not a Vertex/Firestore round-trip — outside the "latency now" target. If cold-start p99 later matters, prefer Cloud Run min-instances or a separate warm-up probe.
- **Pre-filtered vector search ("filters on top of embeddings"):** intentionally deferred. When filters land, the change is call-site only: compute the filter set from Firestore, then call the new `searchWithin` — no interface or storage change. This plan deliberately ships `searchWithin` now so that future work is not a rewrite.
