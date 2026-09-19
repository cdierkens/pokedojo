# Card Search v2 · PR 1 (Data plane) — Implementation Plan

Spec: `docs/specs/2026-09-18-card-search-v2.md`
Branch: `feat/card-search-v2-data-plane` (worktree under `.worktrees/`, off `origin/main`)

Conventions used below:
- Every task is RED → GREEN → commit. Run the test command before the edit to confirm RED, after to confirm GREEN.
- `LOW_CONFIDENCE_THRESHOLD` (0.7) from `@pokedojo/types` is the review threshold (spec said 0.6; the constant already exists — reuse it).
- Deviations from spec noted inline with **Deviation:**.

---

## Task 1: Adding `Format`, `FORMAT_RULES`, and legality predicates to logic ✅/❌

**Files:** `packages/logic/src/format/format.ts` (new), `packages/logic/src/format/format.test.ts` (new), `packages/logic/src/format/index.ts` (new), `packages/logic/src/index.ts`

### Edit 1.1: Create the test (RED)
**File:** `packages/logic/src/format/format.test.ts` (new)
```ts
import { describe, expect, it } from "vitest";

import { FORMAT_RULES, FORMATS, isLegalPrinting, legalNamesFor, STANDARD_REG_MARK } from "./format.js";

describe("FORMAT_RULES", () => {
  it("declares every format", () => {
    expect(FORMATS).toEqual(["standard", "expanded", "glc"]);
    for (const f of FORMATS) expect(FORMAT_RULES[f].format).toBe(f);
  });

  it("standard starts at H", () => {
    expect(STANDARD_REG_MARK).toBe("H");
    expect(FORMAT_RULES.standard.regMarkMin).toBe("H");
  });
});

describe("isLegalPrinting", () => {
  it("accepts marks at or above the format minimum", () => {
    expect(isLegalPrinting({ name: "Pikachu ex", regulationMark: "H" }, "standard")).toBe(true);
    expect(isLegalPrinting({ name: "Pikachu ex", regulationMark: "J" }, "standard")).toBe(true);
  });

  it("rejects marks below the minimum", () => {
    expect(isLegalPrinting({ name: "Old", regulationMark: "G" }, "standard")).toBe(false);
  });

  it("rejects a null mark when the format requires one", () => {
    expect(isLegalPrinting({ name: "Charizard", regulationMark: null }, "standard")).toBe(false);
  });

  it("accepts a null mark when the format has no mark requirement", () => {
    expect(isLegalPrinting({ name: "Charizard", regulationMark: null }, "expanded")).toBe(true);
  });

  it("rejects banned names regardless of mark", () => {
    const rules = FORMAT_RULES.glc;
    const banned = [...rules.bannedNames][0];
    if (banned === undefined) return;
    expect(isLegalPrinting({ name: banned, regulationMark: "J" }, "glc")).toBe(false);
  });
});

describe("legalNamesFor", () => {
  it("includes a name when any printing is legal", () => {
    const names = legalNamesFor(
      [
        { name: "Boss's Orders", regulationMark: "G" },
        { name: "Boss's Orders", regulationMark: "H" },
        { name: "Old Card", regulationMark: "F" },
      ],
      "standard",
    );
    expect(names.has("Boss's Orders")).toBe(true);
    expect(names.has("Old Card")).toBe(false);
  });
});
```

### Edit 1.2: Create the module (GREEN)
**File:** `packages/logic/src/format/format.ts` (new)
```ts
/**
 * Format — the top-level legality dimension. Every pool, index, and legality
 * check is parameterized by format; never compare regulation marks at call
 * sites. Only `standard` has a populated pool today.
 */
import { Data } from "effect";

export const FORMATS = ["standard", "expanded", "glc"] as const;
export type Format = (typeof FORMATS)[number];

/** The regulation mark at which Standard legality begins (H-on). */
export const STANDARD_REG_MARK = "H";

export interface FormatRules {
  /** Card names banned in this format. Empty for Standard. */
  readonly bannedNames: ReadonlySet<string>;
  readonly format: Format;
  /** Inclusive lowest legal regulation mark; null = no mark requirement. */
  readonly regMarkMin: null | string;
}

export const FORMAT_RULES: Readonly<Record<Format, FormatRules>> = {
  expanded: { bannedNames: new Set(), format: "expanded", regMarkMin: null },
  glc: { bannedNames: new Set(), format: "glc", regMarkMin: null },
  standard: { bannedNames: new Set(), format: "standard", regMarkMin: STANDARD_REG_MARK },
};

/** Formats whose card pool is populated (classified + embedded). */
export const POPULATED_FORMATS: ReadonlySet<Format> = new Set<Format>(["standard"]);

export interface LegalityCardInput {
  readonly name: string;
  readonly regulationMark: null | string;
}

/** Card-level legality only. Deck-level rules (singleton, one type) live in deck tooling. */
export function isLegalPrinting(card: LegalityCardInput, format: Format): boolean {
  const rules = FORMAT_RULES[format];
  if (rules.bannedNames.has(card.name)) return false;
  if (rules.regMarkMin === null) return true;
  if (card.regulationMark === null) return false;
  return card.regulationMark >= rules.regMarkMin;
}

/** Name-based legality: any legal printing of a name makes every printing of it legal. */
export function legalNamesFor(cards: readonly LegalityCardInput[], format: Format): ReadonlySet<string> {
  const names = new Set<string>();
  for (const card of cards) {
    if (isLegalPrinting(card, format)) names.add(card.name);
  }
  return names;
}

export class FormatNotPopulatedError extends Data.TaggedError("FormatNotPopulatedError")<{
  readonly format: Format;
}> {}
```

### Edit 1.3: Barrel
**File:** `packages/logic/src/format/index.ts` (new)
```ts
export {
  FORMAT_RULES,
  FORMATS,
  FormatNotPopulatedError,
  isLegalPrinting,
  legalNamesFor,
  POPULATED_FORMATS,
  STANDARD_REG_MARK,
} from "./format.js";
export type { Format, FormatRules, LegalityCardInput } from "./format.js";
```

### Edit 1.4: Export from logic root
**File:** `packages/logic/src/index.ts`
old_str:
```
export * from "./decklist/index.js";
export * from "./dojo/index.js";
```
new_str:
```
export * from "./decklist/index.js";
export * from "./dojo/index.js";
export * from "./format/index.js";
```

### Test
```bash
pnpm --filter @pokedojo/logic test -- format
# Expected: PASS (7 tests)
```

### Commit
```bash
git commit -m "feat(logic): add Format, FORMAT_RULES and isLegalPrinting"
```

---

## Task 2: Retiring the duplicate `STANDARD_REG_MARK` in card-registry ✅/❌

**Files:** `packages/logic/src/card-registry/regulation-mark.ts`, `packages/logic/src/card-registry/index.ts`

`STANDARD_REG_MARK` is now defined once in `format.ts`; card-registry re-uses it so both paths compile against a single constant. The existing test (`regulation-mark.test.ts`) still imports from `./regulation-mark.js` and passes unchanged.

### Edit 2.1
**File:** `packages/logic/src/card-registry/regulation-mark.ts`
old_str:
```
/** The regulation mark at which Standard legality begins (H-on). */
export const STANDARD_REG_MARK = "H";
```
new_str:
```
import { STANDARD_REG_MARK } from "../format/format.js";

export { STANDARD_REG_MARK };
```

### Edit 2.2: Avoid a duplicate export from the logic root
`packages/logic/src/index.ts` does `export *` from both `card-registry` and `format`; TypeScript rejects the same name re-exported from two star exports. Stop exporting it from card-registry's barrel.
**File:** `packages/logic/src/card-registry/index.ts`
old_str:
```
export { normalizeRegMark, regMarkFloor, STANDARD_REG_MARK } from "./regulation-mark.js";
```
new_str:
```
export { normalizeRegMark, regMarkFloor } from "./regulation-mark.js";
```

### Test
```bash
pnpm --filter @pokedojo/logic test -- regulation-mark && pnpm --filter @pokedojo/logic typecheck
# Expected: PASS
```

### Commit
```bash
git commit -m "refactor(logic): source STANDARD_REG_MARK from FORMAT_RULES"
```

---

## Task 3: Routing `CardRepository` legality through `isLegalPrinting` ✅/❌

**Files:** `packages/db/src/queries/card-repository-firestore.ts`

**Deviation:** interface signatures are unchanged in PR 1 (no `format` parameter yet). The four `"H"` sites route through `FORMAT_RULES`/`isLegalPrinting` so the threshold has a single owner; a `format` argument is added in PR 2 when search needs it. Existing tests cover behavior (no change expected).

### Edit 3.1: Imports
old_str:
```
import { cardDocId, CardRepository as CardRepositoryTag, padLocalId, RepositoryError } from "@pokedojo/logic";
```
new_str:
```
import { cardDocId, CardRepository as CardRepositoryTag, FORMAT_RULES, isLegalPrinting, padLocalId, RepositoryError } from "@pokedojo/logic";
```

### Edit 3.2: Standard pool query
old_str:
```
          // Standard rotation as of April 2026 dropped reg F+G. Keep in sync
          // with getStandardPrintsByName's client-side filter below.
          const snap = await db
            .collection(CARDS_COLLECTION)
            .where("regulationMark", ">=", "H")
            .get();
```
new_str:
```
          const snap = await db
            .collection(CARDS_COLLECTION)
            .where("regulationMark", ">=", FORMAT_RULES.standard.regMarkMin)
            .get();
```

### Edit 3.3: `getCard` legality
old_str:
```
          legality: {
            expanded: true,
            standard: typeof data.regulationMark === "string"
              ? data.regulationMark >= "H"
              : false,
          },
          name: typeof data.name === "string" ? data.name : "",
          rarity: typeof data.rarity === "string" ? data.rarity : undefined,
          ref,
```
new_str:
```
          legality: {
            expanded: true,
            standard: isLegalPrinting(
              {
                name: typeof data.name === "string" ? data.name : "",
                regulationMark: typeof data.regulationMark === "string" ? data.regulationMark : null,
              },
              "standard",
            ),
          },
          name: typeof data.name === "string" ? data.name : "",
          rarity: typeof data.rarity === "string" ? data.rarity : undefined,
          ref,
```

### Edit 3.4: `getCardsByName` legality
old_str:
```
              legality: {
                expanded: true,
                standard: typeof data.regulationMark === "string"
                  ? data.regulationMark >= "H"
                  : false,
              },
              name: typeof data.name === "string" ? data.name : "",
              rarity: typeof data.rarity === "string" ? data.rarity : undefined,
              ref: { collectorNumber: localId, setCode },
```
new_str:
```
              legality: {
                expanded: true,
                standard: isLegalPrinting(
                  {
                    name: typeof data.name === "string" ? data.name : "",
                    regulationMark: typeof data.regulationMark === "string" ? data.regulationMark : null,
                  },
                  "standard",
                ),
              },
              name: typeof data.name === "string" ? data.name : "",
              rarity: typeof data.rarity === "string" ? data.rarity : undefined,
              ref: { collectorNumber: localId, setCode },
```

### Edit 3.5: `getStandardPrintsByName` filter
old_str:
```
            const reg = typeof data.regulationMark === "string" ? data.regulationMark : "";
            if (reg < "H") continue;
```
new_str:
```
            const reg = typeof data.regulationMark === "string" ? data.regulationMark : "";
            const cardName = typeof data.name === "string" ? data.name : name;
            if (!isLegalPrinting({ name: cardName, regulationMark: reg === "" ? null : reg }, "standard")) continue;
```

### Test
```bash
pnpm --filter @pokedojo/db test -- card-repository && pnpm --filter @pokedojo/db typecheck
# Expected: PASS
```

### Commit
```bash
git commit -m "refactor(db): route CardRepository legality through isLegalPrinting"
```

---

## Task 4: Using `isLegalPrinting` in the card-detail route ✅/❌

**Files:** `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`

### Edit 4.1: Import
old_str:
```
import { cardDocId, cardHref, CardRepository } from "@pokedojo/logic";
```
new_str:
```
import { cardDocId, cardHref, CardRepository, isLegalPrinting } from "@pokedojo/logic";
```

### Edit 4.2: Legality badge
old_str:
```
  const standard = result.value.card.regulationMark !== null && result.value.card.regulationMark >= "H";
```
new_str:
```
  const standard = isLegalPrinting(
    { name: result.value.card.name, regulationMark: result.value.card.regulationMark },
    "standard",
  );
```

### Test
```bash
pnpm --filter @pokedojo/web typecheck
# Expected: PASS
```

### Commit
```bash
git commit -m "refactor(web): use isLegalPrinting for card-detail legality badge"
```

---

## Task 5: Making reclassify format-aware (`reclassifyPool`) and dropping the cursor ✅/❌

**Files:** `packages/db/src/queries/card-function-reclassify.ts`, `-firestore.ts`, `.test.ts`

**Deviation:** Task 5 and the "force path" half of Task 10 merge here — the module is rewritten once. The indexer (Task 9) makes `--resume` obsolete (it's incremental by construction), so the cursor is removed. `reclassifyPool` is the *force* path: reclassify every legal card in `format`. CLI wiring (`--format`, drop `--resume`) is Task 10.

### Edit 5.1: Rewrite the test (RED)
**File:** `packages/db/src/queries/card-function-reclassify.test.ts` — replace entire file:
```ts
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { CardFunctionClassifier } from "./card-function-classifier.js";

import { MANUAL_FUNCTION_SEED } from "../seed/card-functions-manual.js";
import { CardFunctionClassifyError } from "./card-function-classifier.js";
import { reclassifyPool, type ReclassifyStore } from "./card-function-reclassify.js";

function makeClassifier(reclassified: string[]): CardFunctionClassifier {
  return {
    classify: () => Effect.succeed([]),
    classifyMany: () => Effect.succeed(new Map()),
    reclassify: (id) => {
      reclassified.push(id);
      return Effect.succeed([]);
    },
  };
}

function makeStore(cardIds: readonly string[]) {
  const state: { formatsRequested: string[]; seedUpserts: string[] } = { formatsRequested: [], seedUpserts: [] };
  const store: ReclassifyStore = {
    listLegalCardIds: (format) => {
      state.formatsRequested.push(format);
      return Effect.succeed(cardIds);
    },
    upsertSeed: (docId) => {
      state.seedUpserts.push(docId);
      return Effect.succeed(undefined);
    },
  };
  return { state, store };
}

describe("reclassifyPool", () => {
  it("upserts the manual seed and reclassifies every legal card in the format", async () => {
    const { state, store } = makeStore(["SSP-076", "TWM-130"]);
    const reclassified: string[] = [];

    const result = await Effect.runPromise(reclassifyPool("standard", store, makeClassifier(reclassified)));

    expect(result.processed).toBe(2);
    expect(result.failed).toEqual([]);
    expect(reclassified).toEqual(["SSP-076", "TWM-130"]);
    expect(state.formatsRequested).toEqual(["standard"]);
    for (const docId of MANUAL_FUNCTION_SEED.keys()) {
      expect(state.seedUpserts).toContain(docId);
    }
  });

  it("honors the limit option and stops after N cards", async () => {
    const { store } = makeStore(["A-001", "B-002", "C-003", "D-004"]);
    const reclassified: string[] = [];

    const result = await Effect.runPromise(reclassifyPool("standard", store, makeClassifier(reclassified), { limit: 2 }));

    expect(result.processed).toBe(2);
    expect(reclassified).toEqual(["A-001", "B-002"]);
  });

  it("continues past per-card failures and reports the failed ids", async () => {
    const classifier: CardFunctionClassifier = {
      classify: () => Effect.succeed([]),
      classifyMany: () => Effect.succeed(new Map()),
      reclassify: (id) => (id === "B-002" ? Effect.fail(new CardFunctionClassifyError({ message: "boom" })) : Effect.succeed([])),
    };
    const { store } = makeStore(["A-001", "B-002", "C-003"]);

    const result = await Effect.runPromise(reclassifyPool("standard", store, classifier));

    expect(result.processed).toBe(3);
    expect(result.failed).toEqual(["B-002"]);
  });

  it("fails with FormatNotPopulatedError for an unpopulated format", async () => {
    const { store } = makeStore(["A-001"]);

    const result = await Effect.runPromise(reclassifyPool("glc", store, makeClassifier([])).pipe(Effect.either));

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left._tag).toBe("FormatNotPopulatedError");
  });
});
```

### Edit 5.2: Rewrite the module (GREEN)
**File:** `packages/db/src/queries/card-function-reclassify.ts` — replace entire file:
```ts
import type { Format } from "@pokedojo/logic";
import type { CardFunctionEntry } from "@pokedojo/types";

import { FormatNotPopulatedError, POPULATED_FORMATS } from "@pokedojo/logic";
import { Data, Effect } from "effect";

import type { CardFunctionClassifier } from "./card-function-classifier.js";

import { MANUAL_FUNCTION_SEED } from "../seed/card-functions-manual.js";

/**
 * Force reclassification of a format's legal card pool.
 *
 * Upserts the manual ground-truth seed, then reclassifies every legal card
 * with the current prompt in bounded-concurrency batches. This is the
 * *force* path — the incremental indexer (`card-function-indexer`) only
 * fills gaps. `CardFunctionClassifier` skips `manual`/`seed` docs, so the
 * seed is never overwritten.
 */

export interface ReclassifyOptions {
  readonly concurrency?: number;
  readonly limit?: number;
}

/** Outcome of a reclassification pass — processed count plus the doc IDs that failed. */
export interface ReclassifyResult {
  readonly failed: readonly string[];
  readonly processed: number;
}

/** Minimal Firestore seam so the orchestration is testable without real Firestore. */
export interface ReclassifyStore {
  readonly listLegalCardIds: (format: Format) => Effect.Effect<readonly string[], BulkReclassifyError>;
  readonly upsertSeed: (docId: string, doc: Record<string, unknown>) => Effect.Effect<void, BulkReclassifyError>;
}

export class BulkReclassifyError extends Data.TaggedError("BulkReclassifyError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export function reclassifyPool(
  format: Format,
  store: ReclassifyStore,
  classifier: CardFunctionClassifier,
  opts?: ReclassifyOptions,
): Effect.Effect<ReclassifyResult, BulkReclassifyError | FormatNotPopulatedError> {
  const concurrency = opts?.concurrency ?? 8;
  const limit = opts?.limit ?? Number.POSITIVE_INFINITY;

  return Effect.gen(function* () {
    if (!POPULATED_FORMATS.has(format)) return yield* new FormatNotPopulatedError({ format });

    yield* Effect.all(
      [...MANUAL_FUNCTION_SEED].map(([docId, seed]) => store.upsertSeed(docId, buildSeedDoc(docId, seed.entries))),
      { concurrency },
    );

    const cardIds = (yield* store.listLegalCardIds(format)).slice(0, limit);

    let processed = 0;
    const failed: string[] = [];
    for (let i = 0; i < cardIds.length; i += concurrency) {
      const batch = cardIds.slice(i, i + concurrency);
      const results = yield* Effect.all(
        batch.map((id) => classifier.reclassify(id).pipe(Effect.either)),
        { concurrency },
      );
      for (let j = 0; j < batch.length; j++) {
        const id = batch[j];
        const res = results[j];
        if (id !== undefined && res?._tag === "Left") failed.push(id);
      }
      processed += batch.length;
    }

    return { failed, processed };
  });
}

// Stable provenance timestamp for the manual seed — it is ground truth, not a
// freshly-classified doc, so re-upserting must not churn `classifiedAt`.
const SEED_CLASSIFIED_AT = "2026-08-22T00:00:00.000Z";

export function buildSeedDoc(docId: string, entries: readonly CardFunctionEntry[]): Record<string, unknown> {
  return {
    cardId: docId,
    classifiedAt: SEED_CLASSIFIED_AT,
    classifiedBy: "manual",
    entries: entries.map((e) => ({
      confidence: e.confidence,
      function: e.function,
      primary: e.primary,
      scope: e.scope,
      source: e.source,
      strength: e.strength,
      target: e.target,
    })),
    functions: [...new Set(entries.map((e) => e.function))],
  };
}
```

### Edit 5.3: Firestore store
**File:** `packages/db/src/queries/card-function-reclassify-firestore.ts` — replace entire file:
```ts
import type { Firestore } from "@google-cloud/firestore";

import { FORMAT_RULES, isLegalPrinting } from "@pokedojo/logic";
import { Effect } from "effect";

import { BulkReclassifyError, type ReclassifyStore } from "./card-function-reclassify.js";

const CARDS_COLLECTION = "cards";
const CARD_FUNCTIONS_COLLECTION = "card_functions";

const wrap = (operation: string) => (cause: unknown) =>
  new BulkReclassifyError({
    cause,
    message: `${operation}: ${cause instanceof Error ? cause.message : String(cause)}`,
  });

export function makeFirestoreReclassifyStore(db: Firestore): ReclassifyStore {
  return {
    listLegalCardIds: (format) =>
      Effect.tryPromise({
        catch: wrap("listLegalCardIds"),
        try: async () => {
          const min = FORMAT_RULES[format].regMarkMin;
          const col = db.collection(CARDS_COLLECTION);
          const snap = await (min === null ? col.get() : col.where("regulationMark", ">=", min).get());
          const ids: string[] = [];
          for (const d of snap.docs) {
            const data = d.data();
            const name = typeof data.name === "string" ? data.name : "";
            const regulationMark = typeof data.regulationMark === "string" ? data.regulationMark : null;
            if (isLegalPrinting({ name, regulationMark }, format)) ids.push(d.id);
          }
          return ids.sort();
        },
      }),

    upsertSeed: (docId, doc) =>
      Effect.tryPromise({
        catch: wrap("upsertSeed"),
        try: () => db.collection(CARD_FUNCTIONS_COLLECTION).doc(docId).set(doc),
      }),
  };
}
```

### Edit 5.4: Index export
**File:** `packages/db/src/index.ts`
old_str:
```
export { BulkReclassifyError, reclassifyStandardPool } from './queries/card-function-reclassify.js';
```
new_str:
```
export { buildSeedDoc, BulkReclassifyError, reclassifyPool } from './queries/card-function-reclassify.js';
```

`scripts/commands/cards.ts` will fail typecheck until Task 10 — acceptable within the branch; run only the db tests here.

### Test
```bash
pnpm --filter @pokedojo/db test -- card-function-reclassify
# Expected: PASS (4 tests)
```

### Commit
```bash
git commit -m "feat(db): reclassifyPool is format-aware and drops the resume cursor"
```

---

## Task 6: Adding `CardFunctionQueries.listClassifiedIds` ✅/❌

**Files:** `packages/db/src/queries/card-functions.ts`, `card-functions-firestore.ts`

The indexer needs the set of already-classified ids without loading every doc. Firestore `select()` with no fields returns id-only rows.

### Edit 6.1: Interface
**File:** `packages/db/src/queries/card-functions.ts`
old_str:
```
  /** Return every classified doc that has at least one entry below `threshold` confidence. */
  readonly listLowConfidence: (
```
new_str:
```
  /** Every cardId that has a classification doc (id-only projection; no entries loaded). */
  readonly listClassifiedIds: () => Effect.Effect<ReadonlySet<string>, FirestoreInfraError>;

  /** Return every classified doc that has at least one entry below `threshold` confidence. */
  readonly listLowConfidence: (
```

### Edit 6.2: Implementation
**File:** `packages/db/src/queries/card-functions-firestore.ts`
old_str:
```
    listLowConfidence: (threshold, limit) =>
      Effect.gen(function* () {
        const snapshot = yield* Effect.tryPromise({
          catch: (err) => classifyFirestoreError("cardFunctions.listLowConfidence", err),
```
new_str:
```
    listClassifiedIds: () =>
      Effect.tryPromise({
        catch: (err) => classifyFirestoreError("cardFunctions.listClassifiedIds", err),
        try: async () => {
          const snapshot = await db.collection(COLLECTION).select().get();
          return new Set(snapshot.docs.map((d) => d.id));
        },
      }),

    listLowConfidence: (threshold, limit) =>
      Effect.gen(function* () {
        const snapshot = yield* Effect.tryPromise({
          catch: (err) => classifyFirestoreError("cardFunctions.listLowConfidence", err),
```

### Test
No unit test seam for the Firestore impl (consistent with siblings). Any test double of `CardFunctionQueries` must gain the new member:
```bash
pnpm --filter @pokedojo/db typecheck && pnpm --filter @pokedojo/web typecheck
# Expected: PASS. If a mock fails to compile, add `listClassifiedIds: () => Effect.succeed(new Set())`.
```

### Commit
```bash
git commit -m "feat(db): add CardFunctionQueries.listClassifiedIds"
```

---

## Task 7: Introducing a per-format `EmbeddingStore` ✅/❌

**Files:** `packages/db/src/embeddings/embedding-store.ts` (new), `embedding-store.test.ts` (new), `embedding-index.ts`, `packages/db/src/index.ts`

**Deviation:** spec put `ids()`/`append()` on `EmbeddingIndex`. A separate write-side `EmbeddingStore` keeps `EmbeddingIndex` read-only and lazily cached; the two share `embeddingsObjectPath(format)` and the blob schema. Cross-process cache invalidation is not needed (web reloads on deploy; indexer runs in a separate Cloud Run job).

### Edit 7.1: Test (RED)
**File:** `packages/db/src/embeddings/embedding-store.test.ts` (new)
```ts
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { type BlobIO, embeddingsObjectPath, makeEmbeddingStore } from "./embedding-store.js";

function makeBlobIO(initial: Record<string, string>) {
  const objects = new Map(Object.entries(initial));
  const io: BlobIO = {
    read: (path) => Effect.succeed(objects.get(path) ?? null),
    write: (path, body) => {
      objects.set(path, body);
      return Effect.succeed(undefined);
    },
  };
  return { io, objects };
}

const existing = JSON.stringify({
  dimensions: 3,
  generatedAt: "2026-08-18T00:00:00Z",
  vectors: { "SSP-076": [1, 0, 0] },
  version: 1,
});

describe("embeddingsObjectPath", () => {
  it("is keyed by format", () => {
    expect(embeddingsObjectPath("standard")).toBe("card-embeddings/standard.json");
    expect(embeddingsObjectPath("glc")).toBe("card-embeddings/glc.json");
  });
});

describe("EmbeddingStore", () => {
  it("lists ids in the blob", async () => {
    const { io } = makeBlobIO({ [embeddingsObjectPath("standard")]: existing });
    const store = makeEmbeddingStore(io);
    const ids = await Effect.runPromise(store.ids("standard"));
    expect([...ids]).toEqual(["SSP-076"]);
  });

  it("returns an empty set when the blob is missing", async () => {
    const store = makeEmbeddingStore(makeBlobIO({}).io);
    const ids = await Effect.runPromise(store.ids("standard"));
    expect(ids.size).toBe(0);
  });

  it("appends by read-merge-write, preserving existing vectors", async () => {
    const { io, objects } = makeBlobIO({ [embeddingsObjectPath("standard")]: existing });
    const store = makeEmbeddingStore(io);
    await Effect.runPromise(store.append("standard", [{ cardId: "SSP-077", vector: [0, 1, 0] }]));
    const blob = JSON.parse(objects.get(embeddingsObjectPath("standard")) ?? "{}");
    expect(Object.keys(blob.vectors).sort()).toEqual(["SSP-076", "SSP-077"]);
    expect(blob.dimensions).toBe(3);
  });

  it("creates the blob when appending to a missing format", async () => {
    const { io, objects } = makeBlobIO({});
    const store = makeEmbeddingStore(io);
    await Effect.runPromise(store.append("glc", [{ cardId: "A-001", vector: [1, 2, 3] }]));
    const blob = JSON.parse(objects.get(embeddingsObjectPath("glc")) ?? "{}");
    expect(blob.dimensions).toBe(3);
    expect(blob.vectors["A-001"]).toEqual([1, 2, 3]);
  });

  it("rejects a dimension mismatch", async () => {
    const { io } = makeBlobIO({ [embeddingsObjectPath("standard")]: existing });
    const store = makeEmbeddingStore(io);
    const result = await Effect.runPromise(
      store.append("standard", [{ cardId: "X", vector: [1, 2] }]).pipe(Effect.either),
    );
    expect(result._tag).toBe("Left");
  });
});
```

### Edit 7.2: Module (GREEN)
**File:** `packages/db/src/embeddings/embedding-store.ts` (new)
```ts
/**
 * EmbeddingStore — write side of the per-format GCS embedding blobs.
 * Read side is `EmbeddingIndex`. Both address blobs via `embeddingsObjectPath`.
 */
import type { Format } from "@pokedojo/logic";

import { Storage } from "@google-cloud/storage";
import { Context, Data, Effect, Layer, Schema } from "effect";

export const EmbeddingsBlobSchema = Schema.Struct({
  dimensions: Schema.Number,
  generatedAt: Schema.String,
  vectors: Schema.Record({ key: Schema.String, value: Schema.Array(Schema.Number) }),
  version: Schema.Number,
});
export type EmbeddingsBlob = typeof EmbeddingsBlobSchema.Type;

export const embeddingsObjectPath = (format: Format): string => `card-embeddings/${format}.json`;

export interface EmbeddingRow {
  readonly cardId: string;
  readonly vector: readonly number[];
}

export class EmbeddingStoreError extends Data.TaggedError("EmbeddingStoreError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

/** Object-storage seam; `read` returns null when the object does not exist. */
export interface BlobIO {
  readonly read: (path: string) => Effect.Effect<null | string, EmbeddingStoreError>;
  readonly write: (path: string, body: string) => Effect.Effect<void, EmbeddingStoreError>;
}

export interface EmbeddingStore {
  /** Merge `rows` into the format's blob (read-merge-write). Rejects dimension mismatches. */
  readonly append: (format: Format, rows: readonly EmbeddingRow[]) => Effect.Effect<void, EmbeddingStoreError>;
  /** cardIds currently present in the format's blob; empty when the blob is missing. */
  readonly ids: (format: Format) => Effect.Effect<ReadonlySet<string>, EmbeddingStoreError>;
}

export const EmbeddingStore = Context.GenericTag<EmbeddingStore>("@pokedojo/EmbeddingStore");

const parseBlob = (raw: string): Effect.Effect<EmbeddingsBlob, EmbeddingStoreError> =>
  Effect.gen(function* () {
    const parsed = yield* Effect.try({
      catch: (e) => new EmbeddingStoreError({ cause: e, message: "Invalid embedding blob JSON" }),
      try: () => JSON.parse(raw),
    });
    return yield* Schema.decodeUnknown(EmbeddingsBlobSchema)(parsed).pipe(
      Effect.mapError((e) => new EmbeddingStoreError({ cause: e, message: "Invalid embedding blob" })),
    );
  });

export function makeEmbeddingStore(io: BlobIO): EmbeddingStore {
  const load = (format: Format): Effect.Effect<EmbeddingsBlob | null, EmbeddingStoreError> =>
    Effect.gen(function* () {
      const raw = yield* io.read(embeddingsObjectPath(format));
      return raw === null ? null : yield* parseBlob(raw);
    });

  return {
    append: (format, rows) =>
      Effect.gen(function* () {
        if (rows.length === 0) return;
        const current = yield* load(format);
        const first = rows[0];
        const dimensions = current?.dimensions ?? first?.vector.length ?? 0;
        for (const row of rows) {
          if (row.vector.length !== dimensions) {
            return yield* new EmbeddingStoreError({
              message: `Dimension mismatch for ${row.cardId}: expected ${dimensions}, got ${row.vector.length}`,
            });
          }
        }
        const vectors: Record<string, readonly number[]> = { ...(current?.vectors ?? {}) };
        for (const row of rows) vectors[row.cardId] = row.vector;
        const next: EmbeddingsBlob = {
          dimensions,
          generatedAt: new Date().toISOString(),
          vectors,
          version: current?.version ?? 1,
        };
        yield* io.write(embeddingsObjectPath(format), JSON.stringify(next));
      }),

    ids: (format) =>
      Effect.map(load(format), (blob) => new Set(blob === null ? [] : Object.keys(blob.vectors))),
  };
}

// ---------------------------------------------------------------------------
// GCS-backed Live layer
// ---------------------------------------------------------------------------

const EMBEDDINGS_BUCKET = process.env.EMBEDDINGS_BUCKET;

const requireBucket = (): Effect.Effect<string, EmbeddingStoreError> =>
  EMBEDDINGS_BUCKET
    ? Effect.succeed(EMBEDDINGS_BUCKET)
    : Effect.fail(new EmbeddingStoreError({ message: "EMBEDDINGS_BUCKET is not set" }));

const gcsBlobIO: BlobIO = {
  read: (path) =>
    Effect.gen(function* () {
      const bucket = yield* requireBucket();
      const file = new Storage().bucket(bucket).file(path);
      const [exists] = yield* Effect.tryPromise({
        catch: (e) => new EmbeddingStoreError({ cause: e, message: `exists(${path}) failed` }),
        try: () => file.exists(),
      });
      if (!exists) return null;
      const [buf] = yield* Effect.tryPromise({
        catch: (e) => new EmbeddingStoreError({ cause: e, message: `download(${path}) failed` }),
        try: () => file.download(),
      });
      return buf.toString("utf8");
    }),
  write: (path, body) =>
    Effect.gen(function* () {
      const bucket = yield* requireBucket();
      yield* Effect.tryPromise({
        catch: (e) => new EmbeddingStoreError({ cause: e, message: `save(${path}) failed` }),
        try: () => new Storage().bucket(bucket).file(path).save(body, { contentType: "application/json" }),
      });
    }),
};

export const EmbeddingStoreLive = Layer.sync(EmbeddingStore, () => makeEmbeddingStore(gcsBlobIO));
```

### Edit 7.3: `EmbeddingIndex` shares the path + schema
**File:** `packages/db/src/embeddings/embedding-index.ts`
old_str:
```
import { Context, Data, Effect, Layer, Schema, SynchronizedRef } from "effect";
```
new_str:
```
import { Context, Data, Effect, Layer, Schema, SynchronizedRef } from "effect";

import { embeddingsObjectPath, EmbeddingsBlobSchema } from "./embedding-store.js";
```
old_str:
```
const EmbeddingsBlobSchema = Schema.Struct({
  dimensions: Schema.Number,
  generatedAt: Schema.String,
  vectors: Schema.Record({ key: Schema.String, value: Schema.Array(Schema.Number) }),
  version: Schema.Number,
});

```
new_str: (empty — delete the block)
old_str:
```
const EMBEDDINGS_OBJECT = "card-embeddings/standard.json";
```
new_str:
```
// Only the Standard pool is embedded today; PR 2 threads `format` through search.
const EMBEDDINGS_OBJECT = embeddingsObjectPath("standard");
```

### Edit 7.4: Export
**File:** `packages/db/src/index.ts`
old_str:
```
export type { ScoredCard } from "./embeddings/embedding-index.js";
```
new_str:
```
export type { ScoredCard } from "./embeddings/embedding-index.js";
export { embeddingsObjectPath, EmbeddingStore, EmbeddingStoreError, EmbeddingStoreLive, makeEmbeddingStore } from "./embeddings/embedding-store.js";
export type { BlobIO, EmbeddingRow } from "./embeddings/embedding-store.js";
```

### Test
```bash
pnpm --filter @pokedojo/db test -- embedding && pnpm --filter @pokedojo/db typecheck
# Expected: PASS (existing embedding-index tests + 6 new)
```

### Commit
```bash
git commit -m "feat(db): add per-format EmbeddingStore for blob append"
```

---

## Task 8: Pure `computeIndexerPlan` + lifted `buildEmbeddingText` ✅/❌

**Files:** `packages/logic/src/format/indexer-plan.ts` (new), `indexer-plan.test.ts` (new), `packages/logic/src/format/index.ts`, `packages/db/src/embeddings/embedding-text.ts` (new), `embedding-text.test.ts` (new), `packages/db/src/index.ts`

### Edit 8.1: Plan test (RED)
**File:** `packages/logic/src/format/indexer-plan.test.ts` (new)
```ts
import { describe, expect, it } from "vitest";

import { computeIndexerPlan } from "./indexer-plan.js";

describe("computeIndexerPlan", () => {
  it("selects legal cards missing from each index independently", () => {
    const plan = computeIndexerPlan({
      classifiedIds: new Set(["A", "B"]),
      embeddedIds: new Set(["A", "C"]),
      legalIds: ["A", "B", "C", "D"],
    });
    expect(plan.toClassify).toEqual(["C", "D"]);
    expect(plan.toEmbed).toEqual(["B", "D"]);
  });

  it("ignores rotated-out ids present in the indexes", () => {
    const plan = computeIndexerPlan({
      classifiedIds: new Set(["OLD"]),
      embeddedIds: new Set(["OLD"]),
      legalIds: ["A"],
    });
    expect(plan.toClassify).toEqual(["A"]);
    expect(plan.toEmbed).toEqual(["A"]);
  });

  it("is a no-op when everything is indexed", () => {
    const plan = computeIndexerPlan({ classifiedIds: new Set(["A"]), embeddedIds: new Set(["A"]), legalIds: ["A"] });
    expect(plan.toClassify).toEqual([]);
    expect(plan.toEmbed).toEqual([]);
  });
});
```

### Edit 8.2: Plan module (GREEN)
**File:** `packages/logic/src/format/indexer-plan.ts` (new)
```ts
/** Pure gap computation for the incremental card-function indexer. */
export interface IndexerPlanInput {
  readonly classifiedIds: ReadonlySet<string>;
  readonly embeddedIds: ReadonlySet<string>;
  readonly legalIds: readonly string[];
}

export interface IndexerPlan {
  readonly toClassify: readonly string[];
  readonly toEmbed: readonly string[];
}

export function computeIndexerPlan(input: IndexerPlanInput): IndexerPlan {
  const toClassify: string[] = [];
  const toEmbed: string[] = [];
  for (const id of input.legalIds) {
    if (!input.classifiedIds.has(id)) toClassify.push(id);
    if (!input.embeddedIds.has(id)) toEmbed.push(id);
  }
  return { toClassify, toEmbed };
}
```

### Edit 8.3: Barrel
**File:** `packages/logic/src/format/index.ts` — append:
```ts
export { computeIndexerPlan } from "./indexer-plan.js";
export type { IndexerPlan, IndexerPlanInput } from "./indexer-plan.js";
```

### Edit 8.4: Embedding-text test (RED)
**File:** `packages/db/src/embeddings/embedding-text.test.ts` (new)
```ts
import { describe, expect, it } from "vitest";

import { buildEmbeddingText } from "./embedding-text.js";

describe("buildEmbeddingText", () => {
  it("joins name, stage/category, effect, abilities and attacks", () => {
    const text = buildEmbeddingText({
      abilities: [{ effect: "Draw a card.", name: "Scan", type: "Ability" }],
      attacks: [{ damage: "30", effect: "Switch.", name: "Poke" }],
      category: "Pokemon",
      docId: "X-001",
      effect: null,
      name: "Testmon",
      stage: "Basic",
    });
    expect(text).toBe("Testmon. Basic Pokemon. Ability Scan: Draw a card. Attack Poke: Switch.");
  });

  it("uses the effect text for trainers", () => {
    const text = buildEmbeddingText({
      abilities: null, attacks: null, category: "Trainer", docId: "X-002", effect: "Search your deck.", name: "Ball", stage: null,
    });
    expect(text).toBe("Ball. Search your deck.");
  });
});
```

### Edit 8.5: Embedding-text module (GREEN) — lifted verbatim from `apps/ingest/src/scripts/embed-cards.ts`
**File:** `packages/db/src/embeddings/embedding-text.ts` (new)
```ts
import { Schema } from "effect";

export const EmbeddingCardDocSchema = Schema.Struct({
  abilities: Schema.NullOr(Schema.Array(Schema.Struct({
    effect: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
    type: Schema.optional(Schema.String),
  }))),
  attacks: Schema.NullOr(Schema.Array(Schema.Struct({
    damage: Schema.optional(Schema.String),
    effect: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
  }))),
  category: Schema.NullOr(Schema.String),
  docId: Schema.String,
  effect: Schema.NullOr(Schema.String),
  name: Schema.String,
  stage: Schema.NullOr(Schema.String),
});
export type EmbeddingCardDoc = typeof EmbeddingCardDocSchema.Type;

export function buildEmbeddingText(card: EmbeddingCardDoc): string {
  const parts: string[] = [`${card.name}.`];
  if (card.stage !== null) parts.push(`${card.stage} ${card.category ?? ""}.`);
  if (card.effect !== null) parts.push(card.effect);
  for (const a of card.abilities ?? []) parts.push(`${a.type ?? "Ability"} ${a.name ?? ""}: ${a.effect ?? ""}`);
  for (const atk of card.attacks ?? []) parts.push(`Attack ${atk.name ?? ""}: ${atk.effect ?? ""}`);
  return parts.filter(Boolean).join(" ");
}
```

### Edit 8.6: Export
**File:** `packages/db/src/index.ts`
old_str:
```
export type { BlobIO, EmbeddingRow } from "./embeddings/embedding-store.js";
```
new_str:
```
export type { BlobIO, EmbeddingRow } from "./embeddings/embedding-store.js";
export { buildEmbeddingText, EmbeddingCardDocSchema } from "./embeddings/embedding-text.js";
export type { EmbeddingCardDoc } from "./embeddings/embedding-text.js";
```

### Test
```bash
pnpm --filter @pokedojo/logic test -- indexer-plan && pnpm --filter @pokedojo/db test -- embedding-text
# Expected: PASS (3 + 2)
```

### Commit
```bash
git commit -m "feat(logic,db): add computeIndexerPlan and lift buildEmbeddingText"
```

---

## Task 9: Indexer run, HTTP handler, route, and scheduler ✅/❌

**Files:** `apps/ingest/src/indexer/card-function-indexer.ts` (new), `card-function-indexer.test.ts` (new), `apps/ingest/src/handlers/card-function-indexer.ts` (new), `apps/ingest/src/server.ts`, `infra/ingest.ts`

**Deviation:** not a `Pipeline` (the transform framework is BQ-input-driven). Dedicated handler at `POST /transform/card-function-indexer`, mounted **before** the `:pipeline` route so it wins. Report written to Firestore `indexer_reports/{format}`.

### Edit 9.1: Test (RED)
**File:** `apps/ingest/src/indexer/card-function-indexer.test.ts` (new)
```ts
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { type IndexerDeps, runCardFunctionIndexer } from "./card-function-indexer.js";

function makeDeps(over: Partial<IndexerDeps> = {}) {
  const classified: string[] = [];
  const embedded: { cardId: string; vector: readonly number[] }[] = [];
  const reports: unknown[] = [];
  const deps: IndexerDeps = {
    classify: (id) => {
      classified.push(id);
      return Effect.succeed([{ confidence: 0.9, function: "draw", primary: true, scope: null, source: null, strength: 1, target: null }]);
    },
    embedTexts: (texts) => Effect.succeed(texts.map(() => [1, 0, 0])),
    listClassifiedIds: () => Effect.succeed(new Set(["A"])),
    listEmbeddedIds: () => Effect.succeed(new Set(["A", "B"])),
    listLegalCards: () => Effect.succeed([
      { abilities: null, attacks: null, category: "Trainer", docId: "A", effect: "x", name: "A", stage: null },
      { abilities: null, attacks: null, category: "Trainer", docId: "B", effect: "y", name: "B", stage: null },
      { abilities: null, attacks: null, category: "Trainer", docId: "C", effect: "z", name: "C", stage: null },
    ]),
    lowConfidenceCount: () => Effect.succeed(4),
    appendEmbeddings: (rows) => {
      embedded.push(...rows);
      return Effect.succeed(undefined);
    },
    writeReport: (report) => {
      reports.push(report);
      return Effect.succeed(undefined);
    },
    ...over,
  };
  return { classified, deps, embedded, reports };
}

describe("runCardFunctionIndexer", () => {
  it("classifies and embeds only the gaps and writes a report", async () => {
    const { classified, deps, embedded, reports } = makeDeps();

    const report = await Effect.runPromise(runCardFunctionIndexer("standard", deps));

    expect(classified).toEqual(["B", "C"]);
    expect(embedded.map((e) => e.cardId)).toEqual(["C"]);
    expect(report.classified).toEqual({ added: 2, before: 1, failed: [] });
    expect(report.embedded).toEqual({ added: 1, before: 2, failed: [] });
    expect(report.legalCount).toBe(3);
    expect(report.lowConfidence).toBe(4);
    expect(reports).toHaveLength(1);
  });

  it("records per-card classification failures without aborting", async () => {
    const { deps } = makeDeps({
      classify: (id) => (id === "B" ? Effect.fail(new Error("boom")) : Effect.succeed([])),
    });

    const report = await Effect.runPromise(runCardFunctionIndexer("standard", deps));

    expect(report.classified.failed).toEqual(["B"]);
    expect(report.classified.added).toBe(1);
  });

  it("fails fast for an unpopulated format", async () => {
    const { deps } = makeDeps();
    const result = await Effect.runPromise(runCardFunctionIndexer("glc", deps).pipe(Effect.either));
    expect(result._tag).toBe("Left");
  });
});
```

### Edit 9.2: Run module (GREEN)
**File:** `apps/ingest/src/indexer/card-function-indexer.ts` (new)
```ts
/**
 * Incremental card-function indexer. For a populated format: find legal
 * cards missing a `card_functions` doc or an embedding vector, fill only
 * those gaps, and persist an `IndexerReport`.
 */
import type { EmbeddingCardDoc, EmbeddingRow } from "@pokedojo/db";
import type { Format } from "@pokedojo/logic";
import type { CardFunctionEntry } from "@pokedojo/types";

import { buildEmbeddingText } from "@pokedojo/db";
import { computeIndexerPlan, FormatNotPopulatedError, POPULATED_FORMATS } from "@pokedojo/logic";
import { Data, Effect } from "effect";

export interface IndexerCounts {
  readonly added: number;
  readonly before: number;
  readonly failed: readonly string[];
}

export interface IndexerReport {
  readonly classified: IndexerCounts;
  readonly durationMs: number;
  readonly embedded: IndexerCounts;
  readonly format: Format;
  readonly legalCount: number;
  readonly lowConfidence: number;
  readonly ranAt: string;
}

export class IndexerError extends Data.TaggedError("IndexerError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

/** Effectful seams; wired from `@pokedojo/db` services in the handler. */
export interface IndexerDeps {
  readonly appendEmbeddings: (rows: readonly EmbeddingRow[]) => Effect.Effect<void, unknown>;
  readonly classify: (cardId: string) => Effect.Effect<readonly CardFunctionEntry[], unknown>;
  readonly embedTexts: (texts: readonly string[]) => Effect.Effect<readonly (readonly number[])[], unknown>;
  readonly listClassifiedIds: () => Effect.Effect<ReadonlySet<string>, unknown>;
  readonly listEmbeddedIds: (format: Format) => Effect.Effect<ReadonlySet<string>, unknown>;
  readonly listLegalCards: (format: Format) => Effect.Effect<readonly EmbeddingCardDoc[], unknown>;
  readonly lowConfidenceCount: () => Effect.Effect<number, unknown>;
  readonly writeReport: (report: IndexerReport) => Effect.Effect<void, unknown>;
}

const CLASSIFY_CONCURRENCY = 8;
const EMBED_BATCH_SIZE = 128;

const wrap = (step: string) => (cause: unknown) =>
  new IndexerError({ cause, message: `${step}: ${cause instanceof Error ? cause.message : String(cause)}` });

export function runCardFunctionIndexer(
  format: Format,
  deps: IndexerDeps,
): Effect.Effect<IndexerReport, FormatNotPopulatedError | IndexerError> {
  return Effect.gen(function* () {
    if (!POPULATED_FORMATS.has(format)) return yield* new FormatNotPopulatedError({ format });
    const startedAt = Date.now();

    const [cards, classifiedIds, embeddedIds] = yield* Effect.all([
      deps.listLegalCards(format).pipe(Effect.mapError(wrap("listLegalCards"))),
      deps.listClassifiedIds().pipe(Effect.mapError(wrap("listClassifiedIds"))),
      deps.listEmbeddedIds(format).pipe(Effect.mapError(wrap("listEmbeddedIds"))),
    ], { concurrency: 3 });

    const byId = new Map(cards.map((c) => [c.docId, c]));
    const plan = computeIndexerPlan({ classifiedIds, embeddedIds, legalIds: cards.map((c) => c.docId) });

    // Classify gaps — per-card failures are recorded, never fatal.
    const classifyResults = yield* Effect.all(
      plan.toClassify.map((id) => deps.classify(id).pipe(Effect.either)),
      { concurrency: CLASSIFY_CONCURRENCY },
    );
    const classifyFailed = plan.toClassify.filter((_, i) => classifyResults[i]?._tag === "Left");

    // Embed gaps in batches; a failed batch marks all its ids failed.
    const embedFailed: string[] = [];
    let embedAdded = 0;
    for (let i = 0; i < plan.toEmbed.length; i += EMBED_BATCH_SIZE) {
      const ids = plan.toEmbed.slice(i, i + EMBED_BATCH_SIZE);
      const texts = ids.map((id) => {
        const card = byId.get(id);
        return card === undefined ? "" : buildEmbeddingText(card);
      });
      const vectors = yield* deps.embedTexts(texts).pipe(Effect.either);
      if (vectors._tag === "Left") {
        embedFailed.push(...ids);
        continue;
      }
      const rows: EmbeddingRow[] = [];
      for (let j = 0; j < ids.length; j++) {
        const id = ids[j];
        const vector = vectors.right[j];
        if (id !== undefined && vector !== undefined) rows.push({ cardId: id, vector });
      }
      yield* deps.appendEmbeddings(rows).pipe(Effect.mapError(wrap("appendEmbeddings")));
      embedAdded += rows.length;
    }

    const lowConfidence = yield* deps.lowConfidenceCount().pipe(Effect.mapError(wrap("lowConfidenceCount")));

    const report: IndexerReport = {
      classified: { added: plan.toClassify.length - classifyFailed.length, before: classifiedIds.size, failed: classifyFailed },
      durationMs: Date.now() - startedAt,
      embedded: { added: embedAdded, before: embeddedIds.size, failed: embedFailed },
      format,
      legalCount: cards.length,
      lowConfidence,
      ranAt: new Date().toISOString(),
    };
    yield* deps.writeReport(report).pipe(Effect.mapError(wrap("writeReport")));
    return report;
  });
}
```
Note: in the test, `classify` failing with `Error` is fine because `IndexerDeps` error channels are `unknown`. Test 1 asserts `before: 2` for embedded (`A`,`B` embedded) — matches.

### Edit 9.3: Handler
**File:** `apps/ingest/src/handlers/card-function-indexer.ts` (new)
```ts
import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import {
  CardFunctionClassifier,
  CardFunctionClassifierLive,
  CardFunctionQueries,
  CardFunctionQueriesLive,
  CardSearchLive,
  EmbeddingCardDocSchema,
  EmbeddingStore,
  EmbeddingStoreLive,
  FirestoreClient,
  FirestoreClientLive,
  VertexAiLive,
  VertexAiService,
} from "@pokedojo/db";
import { FORMAT_RULES, FORMATS, isLegalPrinting } from "@pokedojo/logic";
import { LOW_CONFIDENCE_THRESHOLD } from "@pokedojo/types";
import { Effect, Layer, Schema } from "effect";

import { type IndexerDeps, runCardFunctionIndexer } from "../indexer/card-function-indexer.js";

const REPORTS_COLLECTION = "indexer_reports";

const Body = Schema.Struct({ format: Schema.optional(Schema.Literal(...FORMATS)) });

const decodeCards = Schema.decodeUnknown(Schema.Array(EmbeddingCardDocSchema), { onExcessProperty: "ignore" });

const IndexerLayer = Layer.mergeAll(
  Layer.provide(CardFunctionClassifierLive, Layer.mergeAll(FirestoreClientLive, VertexAiLive, CardSearchLive)),
  CardFunctionQueriesLive,
  EmbeddingStoreLive,
  FirestoreClientLive,
  VertexAiLive,
);

export const cardFunctionIndexerHandler = Effect.gen(function* () {
  const body = yield* HttpServerRequest.schemaBodyJson(Body);
  const format = body.format ?? "standard";

  const { db } = yield* FirestoreClient;
  const classifier = yield* CardFunctionClassifier;
  const queries = yield* CardFunctionQueries;
  const embeddings = yield* EmbeddingStore;
  const vertex = yield* VertexAiService;

  const deps: IndexerDeps = {
    appendEmbeddings: (rows) => embeddings.append(format, rows),
    classify: (id) => classifier.classify(id),
    embedTexts: (texts) => vertex.embedBatch([...texts]),
    listClassifiedIds: () => queries.listClassifiedIds(),
    listEmbeddedIds: (f) => embeddings.ids(f),
    listLegalCards: (f) =>
      Effect.gen(function* () {
        const min = FORMAT_RULES[f].regMarkMin;
        const col = db.collection("cards");
        const snap = yield* Effect.tryPromise(() => (min === null ? col.get() : col.where("regulationMark", ">=", min).get()));
        const raw = snap.docs
          .filter((d) => {
            const data = d.data();
            const name = typeof data.name === "string" ? data.name : "";
            const regulationMark = typeof data.regulationMark === "string" ? data.regulationMark : null;
            return isLegalPrinting({ name, regulationMark }, f);
          })
          .map((d) => ({ ...d.data(), docId: d.id }));
        return yield* decodeCards(raw);
      }),
    lowConfidenceCount: () => Effect.map(queries.listLowConfidence(LOW_CONFIDENCE_THRESHOLD), (docs) => docs.length),
    writeReport: (report) =>
      Effect.tryPromise(() => db.collection(REPORTS_COLLECTION).doc(report.format).set(report)),
  };

  const report = yield* runCardFunctionIndexer(format, deps);
  yield* Effect.logInfo("card-function-indexer complete").pipe(Effect.annotateLogs({ report: JSON.stringify(report) }));
  return yield* HttpServerResponse.json(report);
}).pipe(
  Effect.provide(IndexerLayer),
  Effect.catchAll((error) => {
    const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "Unknown";
    if (tag === "ParseError" || tag === "RequestError") {
      return HttpServerResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    if (tag === "FormatNotPopulatedError") {
      return HttpServerResponse.json({ error: "Format not populated" }, { status: 422 });
    }
    return HttpServerResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }),
);
```
Verify `CardFunctionClassifierLive`'s requirements in `packages/db/src/queries/card-function-classifier-firestore.ts` before finalising `IndexerLayer`; the layer graph above mirrors `ClassifierLive` in `scripts/commands/cards.ts:185-188`. Note the ingest app has its own `FirestoreClient` tag (`apps/ingest/src/firestore-client.ts`) — this handler intentionally uses the `@pokedojo/db` one throughout.

### Edit 9.4: Route
**File:** `apps/ingest/src/server.ts`
old_str:
```
import { dispatchHandler } from "./handlers/dispatch.js";
```
new_str:
```
import { cardFunctionIndexerHandler } from "./handlers/card-function-indexer.js";
import { dispatchHandler } from "./handlers/dispatch.js";
```
old_str:
```
  HttpRouter.post("/work", workHandler),
  HttpRouter.post("/transform/:pipeline", transformHandler),
```
new_str:
```
  HttpRouter.post("/work", workHandler),
  HttpRouter.post("/transform/card-function-indexer", cardFunctionIndexerHandler),
  HttpRouter.post("/transform/:pipeline", transformHandler),
```

### Edit 9.5: Scheduler
**File:** `infra/ingest.ts`
old_str:
```
    // --- Cloud Scheduler: daily tournament sync ---
```
new_str:
```
    // --- Cloud Scheduler: card-function indexer (classify + embed new legal cards) ---

    new gcp.cloudscheduler.Job("card-function-indexer-daily", {
        name: "pokedojo-card-function-indexer-daily",
        description: "Daily incremental card-function indexer — classifies and embeds newly legal Standard cards (after card-normalizer)",
        schedule: "0 9 * * *", // 9:00am UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/transform/card-function-indexer`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ format: "standard" })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 1,
            minBackoffDuration: "300s",
            maxBackoffDuration: "300s",
            maxDoublings: 1,
        },
    });

    // --- Cloud Scheduler: daily tournament sync ---
```
Also confirm the ingest Cloud Run service has `EMBEDDINGS_BUCKET` and Vertex env/IAM (grep `EMBEDDINGS_BUCKET` in `infra/`); add the env var to the ingest service if only web has it.

### Test
```bash
pnpm --filter @pokedojo/ingest test -- card-function-indexer && pnpm --filter @pokedojo/ingest typecheck && (cd infra && npx tsc --noEmit)
# Expected: PASS (3 tests)
```

### Commit
```bash
git commit -m "feat(ingest): add incremental card-function indexer with daily scheduler"
```

---

## Task 10: CLI `--reclassify-functions` uses `reclassifyPool` with `--format` ✅/❌

**Files:** `scripts/commands/cards.ts`

### Edit 10.1: Import
old_str:
```
  makeFirestoreReclassifyStore,
  reclassifyStandardPool,
```
new_str:
```
  makeFirestoreReclassifyStore,
  reclassifyPool,
```
Also add a `@pokedojo/logic` import for `FORMATS` — if the file has no `from "@pokedojo/logic"` import, add after the `@pokedojo/db` import block:
```
import { FORMATS } from "@pokedojo/logic";
```

### Edit 10.2: Options
old_str:
```
const reclassifyFunctionsOption = Options.boolean("reclassify-functions").pipe(
  Options.withDefault(false),
  Options.withDescription("Bulk reclassify the Standard card pool (overwrites llm tags, skips manual/seed)"),
);
```
new_str:
```
const reclassifyFunctionsOption = Options.boolean("reclassify-functions").pipe(
  Options.withDefault(false),
  Options.withDescription("Force-reclassify every legal card in --format (overwrites llm tags, skips manual/seed)"),
);

const formatOption = Options.choice("format", FORMATS).pipe(
  Options.withDefault("standard"),
  Options.withDescription("Format whose legal pool to reclassify (default: standard)"),
);
```
old_str:
```
const reclassifyResumeOption = Options.boolean("resume").pipe(
  Options.withDefault(false),
  Options.withDescription("Resume --reclassify-functions from the persisted cursor"),
);

```
new_str: (empty — delete)

### Edit 10.3: Command shape
old_str:
```
  { all: allOption, evalFunctions: evalFunctionsOption, exact: exactOption, id: idOption, json: jsonOption, limit: reclassifyLimitOption, name: needleArg, reclassifyFunctions: reclassifyFunctionsOption, resume: reclassifyResumeOption, reviewFunctions: reviewFunctionsOption, searchFunctions: searchFunctionsOption },
```
new_str:
```
  { all: allOption, evalFunctions: evalFunctionsOption, exact: exactOption, format: formatOption, id: idOption, json: jsonOption, limit: reclassifyLimitOption, name: needleArg, reclassifyFunctions: reclassifyFunctionsOption, reviewFunctions: reviewFunctionsOption, searchFunctions: searchFunctionsOption },
```
old_str:
```
  Command.withHandler(({ all, evalFunctions, exact, id, json, limit, name, reclassifyFunctions, resume, reviewFunctions, searchFunctions }) =>
```
new_str:
```
  Command.withHandler(({ all, evalFunctions, exact, format, id, json, limit, name, reclassifyFunctions, reviewFunctions, searchFunctions }) =>
```

### Edit 10.4: Handler body
old_str:
```
        const result = yield* reclassifyStandardPool(store, classifier, {
          limit: Option.getOrUndefined(limit),
          resume,
        });
        console.log(`Reclassified ${result.processed} card(s) (${result.failed.length} failed).`);
```
new_str:
```
        const result = yield* reclassifyPool(format, store, classifier, {
          limit: Option.getOrUndefined(limit),
        });
        console.log(`Reclassified ${result.processed} ${format} card(s) (${result.failed.length} failed).`);
```
`FormatNotPopulatedError` now flows out of the handler's error channel; if the CLI runner requires a specific error union, add `Effect.catchTag("FormatNotPopulatedError", (e) => Effect.sync(() => console.error(`Format ${e.format} has no populated pool`)))` around the reclassify block.

### Test
```bash
pnpm typecheck --filter pokedojo-scripts 2>/dev/null || pnpm typecheck
pnpm ops cards --help | grep -E "format|resume"
# Expected: typecheck PASS; `--format` listed, `--resume` absent
```

### Commit
```bash
git commit -m "feat(cli): reclassify-functions takes --format, drops --resume"
```

---

## Task 11: `VERB_TO_AXIS` + `deriveRoles` in logic ✅/❌

**Files:** `packages/logic/src/deck-audit/derive-roles.ts` (new), `derive-roles.test.ts` (new), `packages/logic/src/deck-audit/index.ts`

### Edit 11.1: Test (RED)
**File:** `packages/logic/src/deck-audit/derive-roles.test.ts` (new)
```ts
import type { CardFunctionEntry } from "@pokedojo/types";

import { CARD_FUNCTION_VERBS } from "@pokedojo/types";
import { describe, expect, it } from "vitest";

import { deriveRoles, deriveRoleMap, VERB_TO_AXIS } from "./derive-roles.js";

const entry = (fn: CardFunctionEntry["function"], strength: number): CardFunctionEntry => ({
  confidence: 0.9, function: fn, primary: true, scope: null, source: null, strength, target: null,
});

describe("VERB_TO_AXIS", () => {
  it("only maps known verbs", () => {
    for (const verb of Object.keys(VERB_TO_AXIS)) expect(CARD_FUNCTION_VERBS).toContain(verb);
  });
});

describe("deriveRoles", () => {
  it("maps verbs onto axes, taking the max strength per axis", () => {
    const roles = deriveRoles([entry("draw", 6), entry("tutor", 8), entry("gust", 5)]);
    expect(roles).toEqual([
      { axis: "draw-search", strength: 8 },
      { axis: "gust-targeting", strength: 5 },
    ]);
  });

  it("drops unmapped verbs", () => {
    expect(deriveRoles([entry("snipe", 9), entry("boost", 4)])).toEqual([]);
  });

  it("clamps strength to 1-10", () => {
    expect(deriveRoles([entry("accel", 0)])).toEqual([{ axis: "energy-accel", strength: 1 }]);
    expect(deriveRoles([entry("accel", 12)])).toEqual([{ axis: "energy-accel", strength: 10 }]);
  });
});

describe("deriveRoleMap", () => {
  it("maps every card and omits cards with no axis", () => {
    const map = deriveRoleMap(new Map([["A", [entry("heal", 3)]], ["B", [entry("prize", 3)]]]));
    expect([...map.keys()]).toEqual(["A"]);
    expect(map.get("A")).toEqual([{ axis: "recovery-tech", strength: 3 }]);
  });
});
```
Check `CardFunctionEntrySchema` field types in `packages/types/src/card-function.ts` before running — `scope`/`source`/`target` may be `optional` rather than `NullOr`; adjust the `entry` helper to match (omit them if optional).

### Edit 11.2: Module (GREEN)
**File:** `packages/logic/src/deck-audit/derive-roles.ts` (new)
```ts
/**
 * Derive deck-audit axis roles from card-function entries. Card roles are a
 * projection of card functions (see CONTEXT.md "Card role (axis)"); the
 * `card_roles` collection no longer exists.
 */
import type { CardFunctionEntry, CardFunctionVerb } from "@pokedojo/types";

import type { CardRoleMap } from "./scorer.js";
import type { AxisId, CardRoleEntry } from "./types.js";

/** Partial map: verbs absent here contribute to no axis. */
export const VERB_TO_AXIS: Readonly<Partial<Record<CardFunctionVerb, AxisId>>> = {
  accel: "energy-accel",
  bounce: "switching-mobility",
  cleanse: "recovery-tech",
  "deck-stack": "draw-search",
  draw: "draw-search",
  "energy-deny": "disruption-control",
  "energy-transfer": "energy-accel",
  gust: "gust-targeting",
  "hand-disrupt": "disruption-control",
  heal: "recovery-tech",
  lock: "disruption-control",
  mill: "disruption-control",
  pivot: "switching-mobility",
  ramp: "energy-accel",
  recover: "recovery-tech",
  tutor: "draw-search",
};

const AXIS_ORDER: readonly AxisId[] = [
  "consistency-setup", "disruption-control", "draw-search", "energy-accel", "gust-targeting", "recovery-tech", "switching-mobility",
];

const clamp = (n: number): number => Math.min(10, Math.max(1, Math.round(n)));

export function deriveRoles(entries: readonly CardFunctionEntry[]): readonly CardRoleEntry[] {
  const best = new Map<AxisId, number>();
  for (const e of entries) {
    const axis = VERB_TO_AXIS[e.function];
    if (axis === undefined) continue;
    const s = clamp(e.strength);
    best.set(axis, Math.max(best.get(axis) ?? 0, s));
  }
  return AXIS_ORDER.flatMap((axis) => {
    const strength = best.get(axis);
    return strength === undefined ? [] : [{ axis, strength }];
  });
}

export function deriveRoleMap(functions: ReadonlyMap<string, readonly CardFunctionEntry[]>): CardRoleMap {
  const out = new Map<string, readonly CardRoleEntry[]>();
  for (const [cardId, entries] of functions) {
    const roles = deriveRoles(entries);
    if (roles.length > 0) out.set(cardId, roles);
  }
  return out;
}
```
If `@pokedojo/types` does not export a `CardFunctionVerb` type, use `(typeof CARD_FUNCTION_VERBS)[number]` locally. Verify `strength` on `CardFunctionEntry` is numeric 1–10 (it is per spec); if it is a different scale, adjust `clamp`.

### Edit 11.3: Barrel
**File:** `packages/logic/src/deck-audit/index.ts` — add:
```ts
export { deriveRoleMap, deriveRoles, VERB_TO_AXIS } from "./derive-roles.js";
```

### Test
```bash
pnpm --filter @pokedojo/logic test -- derive-roles
# Expected: PASS (5 tests)
```

### Commit
```bash
git commit -m "feat(logic): derive deck-audit roles from card functions"
```

---

## Task 12: Deck audit reads `card_functions` and derives roles ✅/❌

**Files:** `apps/web/app/routes/toolbelt.deck-audit.tsx`

### Edit 12.1: Imports
old_str:
```
import {
  ArchetypeProfileQueries,
  ArchetypeProfileQueriesLayer,
  CardClassifier,
  CardClassifierLive,
  CardSearch,
  CardSearchLive,
} from "@pokedojo/db";
```
new_str:
```
import {
  ArchetypeProfileQueries,
  ArchetypeProfileQueriesLayer,
  CardFunctionQueries,
  CardFunctionQueriesLayer,
  CardSearch,
  CardSearchLive,
} from "@pokedojo/db";
```
Then add `deriveRoleMap` to the existing `from "@pokedojo/logic"` value import in the same file (it already imports `rekeyRoleMap`, `scoreDeck`, etc.).

### Edit 12.2: Use functions
old_str:
```
    // 3. Get cached role classifications by doc id, then re-key onto audit ids
    const classifier = yield* CardClassifier;
    const { classified: classifiedByDocId } = yield* classifier.getCachedClassifications(docIds);
    const { classified, unclassified } = rekeyRoleMap(classifiedByDocId, auditIdToDocId, energyIds);
```
new_str:
```
    // 3. Derive axis roles from card_functions by doc id, then re-key onto audit ids
    const functionQueries = yield* CardFunctionQueries;
    const functionsByDocId = yield* functionQueries.getForCards(docIds);
    const classifiedByDocId = deriveRoleMap(functionsByDocId);
    const { classified, unclassified } = rekeyRoleMap(classifiedByDocId, auditIdToDocId, energyIds);
```

### Edit 12.3: Layer
old_str:
```
      Effect.provide(CardClassifierLive),
      Effect.provide(CardSearchLive),
```
new_str:
```
      Effect.provide(CardFunctionQueriesLayer),
      Effect.provide(CardSearchLive),
```

### Test
```bash
pnpm --filter @pokedojo/web typecheck && pnpm --filter @pokedojo/web test -- deck-audit
# Expected: PASS
```
Manual smoke (optional, needs creds): `pnpm --filter @pokedojo/web dev`, paste a Standard deck into /toolbelt/deck-audit, confirm radar renders non-zero axes.

### Commit
```bash
git commit -m "refactor(web): deck audit derives roles from card_functions"
```

---

## Task 13: Deleting the axis classifier, `card_roles` types, and one-off scripts ✅/❌

**Files (delete):** `packages/db/src/queries/card-classifier.ts`, `packages/db/src/queries/card-classifier-firestore.ts`, `scripts/classify-cards.ts`, `apps/ingest/src/scripts/embed-cards.ts`
**Files (edit):** `packages/db/src/index.ts`, `packages/logic/src/deck-audit/types.ts`, `packages/logic/src/deck-audit/index.ts`

### Edit 13.1: Delete files
```bash
git rm packages/db/src/queries/card-classifier.ts packages/db/src/queries/card-classifier-firestore.ts scripts/classify-cards.ts apps/ingest/src/scripts/embed-cards.ts
```
Also delete any sibling `card-classifier*.test.ts` if present (`ls packages/db/src/queries/card-classifier*`).

### Edit 13.2: db index exports
**File:** `packages/db/src/index.ts`
old_str:
```
export { CardClassifierLayer, CardClassifierLive, makeCardClassifier } from './queries/card-classifier-firestore.js';
export { CardClassifier } from './queries/card-classifier.js';
export type { CardClassifierError, CardRoleMap, ClassifierError } from './queries/card-classifier.js';
```
new_str: (empty — delete)

### Edit 13.3: Remove `CardRoles` (the `card_roles` doc shape)
**File:** `packages/logic/src/deck-audit/types.ts`
old_str:
```
/** Role classification stored in the `card_roles` Firestore collection, keyed by card ID */
export interface CardRoles {
  readonly classifiedAt: string;
  readonly classifiedBy: "llm" | "manual";
  readonly roles: readonly CardRoleEntry[];
}

```
new_str: (empty — delete)

**File:** `packages/logic/src/deck-audit/index.ts`
old_str:
```
  CardRoleEntry,
  CardRoles,
```
new_str:
```
  CardRoleEntry,
```
`AxisId`, `CardRoleEntry`, `CardRoleMap` stay — they're the derived-role vocabulary used by scorer/overlay.

### Edit 13.4: Sweep
```bash
grep -rn "CardClassifier\b\|card_roles\|classify-cards\|embed-cards\|CardRoles\b" --include=*.ts --include=*.tsx --include=*.json --include=*.md apps packages scripts infra docs agent-patterns package.json | grep -v node_modules | grep -v "docs/specs/"
```
Fix every hit outside `docs/specs/` (historical specs stay). Expected: `package.json` scripts, `agent-patterns/reading-data.md` (handled in Task 15), maybe `scripts/migrate-card-ids*.ts` string literals (leave — they describe a past migration — or remove the `card_roles` collection entry if it is in an active list).

### Test
```bash
pnpm typecheck && pnpm lint && pnpm test
# Expected: all PASS
```

### Commit
```bash
git commit -m "refactor: retire card_roles classifier and one-off classify/embed scripts"
```

---

## Task 14: `pnpm ops status` shows the indexer report ✅/❌

**Files:** `scripts/commands/status.ts`

### Edit 14.1: Imports
old_str:
```
import { getStatusSummary, type StatusSummary } from "@pokedojo/ingest-framework";
import { Effect } from "effect";
```
new_str:
```
import { getDb } from "@pokedojo/db";
import { getStatusSummary, type StatusSummary } from "@pokedojo/ingest-framework";
import { Effect, Schema } from "effect";
```

### Edit 14.2: Report reader + formatter (insert before `// --- Command Definition ---`)
old_str:
```
// --- Command Definition ---
```
new_str:
```
// --- Indexer report ---

const IndexerCounts = Schema.Struct({ added: Schema.Number, before: Schema.Number, failed: Schema.Array(Schema.String) });
const IndexerReportSchema = Schema.Struct({
  classified: IndexerCounts,
  durationMs: Schema.Number,
  embedded: IndexerCounts,
  format: Schema.String,
  legalCount: Schema.Number,
  lowConfidence: Schema.Number,
  ranAt: Schema.String,
});
type IndexerReport = typeof IndexerReportSchema.Type;

const readIndexerReport = (format: string): Effect.Effect<IndexerReport | null, never> =>
  Effect.gen(function* () {
    const snap = yield* Effect.tryPromise(() => getDb().collection("indexer_reports").doc(format).get());
    if (!snap.exists) return null;
    return yield* Schema.decodeUnknown(IndexerReportSchema, { onExcessProperty: "ignore" })(snap.data());
  }).pipe(Effect.catchAll(() => Effect.succeed(null)));

const formatIndexer = (report: IndexerReport | null): string => {
  if (report === null) return "card-function-indexer (standard): never run";
  const gaps = report.legalCount - (report.classified.before + report.classified.added);
  return [
    `card-function-indexer (${report.format}): ran ${formatTimeAgo(report.ranAt)} in ${formatDuration(report.durationMs)}`,
    `  legal ${report.legalCount} · classified +${report.classified.added} (${report.classified.failed.length} failed) · embedded +${report.embedded.added} (${report.embedded.failed.length} failed)`,
    `  unclassified ${Math.max(0, gaps)} · low-confidence ${report.lowConfidence}`,
  ].join("\n");
};

// --- Command Definition ---
```

### Edit 14.3: Handler
old_str:
```
      const summary = yield* getStatusSummary;

      if (json) {
        yield* Effect.sync(() => console.log(JSON.stringify(summary, null, 2)));
      } else {
        yield* Effect.sync(() => console.log(formatTable(summary)));
      }
```
new_str:
```
      const summary = yield* getStatusSummary;
      const indexer = yield* readIndexerReport("standard");

      if (json) {
        yield* Effect.sync(() => console.log(JSON.stringify({ ...summary, indexer }, null, 2)));
      } else {
        yield* Effect.sync(() => console.log(formatTable(summary)));
        yield* Effect.sync(() => console.log(`\n${formatIndexer(indexer)}`));
      }
```
Confirm the `scripts` package already depends on `@pokedojo/db` (it does — `cards.ts` imports it).

### Test
```bash
pnpm typecheck
pnpm ops status   # needs creds; expect a trailing card-function-indexer line ("never run" until Task 9 has executed in an env)
```

### Commit
```bash
git commit -m "feat(cli): show card-function indexer report in ops status"
```

---

## Task 15: Docs ✅/❌

**Files:** `agent-patterns/reading-data.md`, `agent-patterns/ingest-architecture.md`, `docs/agents/domain-grounding.md`

### Edit 15.1: Service table
**File:** `agent-patterns/reading-data.md`
old_str:
```
| `CardClassifier` | `@pokedojo/CardClassifier` | `card_roles` | `packages/db/src/queries/card-classifier.ts` | `packages/db/src/queries/card-classifier-firestore.ts` |
```
new_str: (empty — delete the row)
old_str:
```
| Look up card role / classification | `CardClassifier` |
```
new_str:
```
| Derive deck-audit axis roles for cards | `CardFunctionQueries.getForCards` → `deriveRoleMap` (`@pokedojo/logic`) |
| Check whether a card is legal in a format | `isLegalPrinting(card, format)` / `legalNamesFor` (`@pokedojo/logic`) — never compare `regulationMark` inline |
```
Also add a row under the service table:
```
| `EmbeddingStore` | `@pokedojo/EmbeddingStore` | GCS `card-embeddings/{format}.json` (write side) | `packages/db/src/embeddings/embedding-store.ts` | same file (`EmbeddingStoreLive`) |
```

### Edit 15.2: Ingest architecture
**File:** `agent-patterns/ingest-architecture.md` — append a section:
```markdown
## Card-function indexer

`POST /transform/card-function-indexer` (Cloud Scheduler `pokedojo-card-function-indexer-daily`, 09:00 UTC, after card-normalizer) is **not** a `Pipeline` — it reads Firestore, not BigQuery. For the requested `format` (default `standard`) it:

1. lists legal cards via `FORMAT_RULES[format]` + `isLegalPrinting`,
2. diffs against `card_functions` ids and the format's embedding blob (`computeIndexerPlan`),
3. classifies gaps via `CardFunctionClassifier.classify` (8-wide) and embeds gaps via Vertex `embedBatch` (128/batch) → `EmbeddingStore.append`,
4. writes `indexer_reports/{format}` (`IndexerReport`: counts, failures, low-confidence total).

Rotated-out cards are never deleted from `card_functions` or the blob. Force a full re-run of classification with `pnpm ops cards --reclassify-functions --format standard`. Read the report with `pnpm ops status`. Code: `apps/ingest/src/indexer/card-function-indexer.ts`, handler `apps/ingest/src/handlers/card-function-indexer.ts`.
```

### Edit 15.3: Domain grounding
**File:** `docs/agents/domain-grounding.md` — locate the legality/regulation-mark guidance (grep `regulationMark\|"H"`) and add one paragraph:
```markdown
Legality is a function of **format** (`Format` in `@pokedojo/logic`): use `isLegalPrinting(card, format)` / `legalNamesFor(cards, format)`. `FORMAT_RULES.standard.regMarkMin` is the single owner of the Standard floor (currently `"H"`); a `null` regulation mark (e.g. 30th Anniversary sets) is never Standard-legal. Only Standard has a populated pool today — other formats fail with `FormatNotPopulatedError`.
```

### Test
None (docs only).

### Commit
```bash
git commit -m "docs: document Format legality, EmbeddingStore and the card-function indexer"
```

---

## Pre-flight (before Task 1)

```bash
git fetch origin main --prune
git worktree add .worktrees/card-search-v2-data-plane -b feat/card-search-v2-data-plane origin/main
cd .worktrees/card-search-v2-data-plane && pnpm install && pnpm test
```
Separately (from the primary checkout, not part of this branch):
- `git add apps/ingest/src/scripts/approve-newsletter.ts && git commit -m "chore(ingest): add approve-newsletter script"`
- `git add CONTEXT.md docs/specs/2026-09-18-card-search-v2.md .agents/plans/card-search-v2-data-plane.md && git commit -m "docs: card search v2 spec and data-plane plan"`
Then rebase the worktree branch onto the updated `main` so the spec is present on the branch.

## Finish

1. `pnpm typecheck && pnpm lint && pnpm test` green in the worktree.
2. Deploy order: infra (`EMBEDDINGS_BUCKET` already on ingest) → ingest → trigger `POST /transform/card-function-indexer` once manually (`triggering-ingest-runs` skill) → verify `pnpm ops status` shows ~3025 legal / me05 (120) classified+embedded → web.
3. Run `code-review` skill, then `finishing-branch` → PR titled `feat: card search v2 data plane (format legality, indexer, derived roles)`.
4. Only after PR 1 merges: PR 2 (engine contract) per spec.
