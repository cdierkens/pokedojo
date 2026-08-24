# Card DocId Dedupe Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reconcile the Firestore `cards` collection so every card is stored under exactly one canonical docId (`${liveCode}-${padStart(localId, paddingWidth)}`), deleting the stale padding-duplicate and tcgdexId-keyed docs that accumulated across historical projection runs.

**Architecture:** A pure classification function in `@pokedojo/logic` decides, from a card's current docId plus the set catalog, whether a doc is already canonical, mis-keyed (needs delete-or-rewrite), or unclassifiable. A one-off Effect script in `apps/ingest/src/scripts/` reads the `sets` collection to build the key→liveCode/paddingWidth context, scans `cards`, applies the pure function, and performs idempotent, batch-committed deletes/rewrites with a `--dry-run` flag.

**Tech Stack:** Effect 3.21.2 (`Effect.gen`, Layers, `@effect/schema`), `@pokedojo/db` Firestore client, Vitest.

---

## Scope (measured 2026-08-24)

Firestore `cards` holds **25,326** docs; the projection input is **20,682** distinct cards, so ~4,644 docs are stale. Classification by docId:

| Category | Count | DocId example | Canonical | Action |
|---|---|---|---|---|
| Canonical | 20,827 | `MEP-066` | (self) | keep |
| Padding-duplicate (liveCode key, short localId) | 2,262 | `ASC-1` | `ASC-001` | delete/rewrite |
| tcgdexId-keyed stale | 2,237 | `sv08-001` | `SSP-001` | delete/rewrite |
| Unclassifiable | ~0 (expected) | — | — | log + skip |

The spec §2 (`docs/specs/2026-08-23-card-data-integrity.md`) named only the padding-duplicate case; the tcgdexId-keyed stale docs are an additional, same-root-cause category (an older normalizer keyed by `setId` instead of `liveCode`) and are folded into the same fix.

## File Structure

- **Create:** `packages/logic/src/card-dedupe/plan.ts` — pure classification + decision functions (no I/O).
- **Create:** `packages/logic/src/card-dedupe/plan.test.ts` — unit tests for the pure functions.
- **Create:** `packages/logic/src/card-dedupe/index.ts` — re-export the pure module.
- **Modify:** `packages/logic/src/index.ts` — add `export * from "./card-dedupe/index.js";`.
- **Create:** `apps/ingest/src/scripts/dedupe-card-docids.ts` — Effect script (scan, classify, batch delete/rewrite, `--dry-run`).

---

## Task 1: Pure classification + decision functions

**Files:**
- Create: `packages/logic/src/card-dedupe/plan.ts`
- Test: `packages/logic/src/card-dedupe/plan.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/logic/src/card-dedupe/plan.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { decideDedupeAction, padLocalId, planCardDocId, type CardDocIdContext } from "./plan.js";

const CTX: CardDocIdContext = {
  liveCodes: new Set(["MEP", "ASC", "SSP", "SVP"]),
  paddingWidthByLiveCode: new Map([
    ["MEP", 3],
    ["ASC", 3],
    ["SSP", 3],
    ["SVP", 3],
  ]),
  tcgdexToLiveCode: new Map([
    ["mep", "MEP"],
    ["me02.5", "ASC"],
    ["sv08", "SSP"],
    ["svp", "SVP"],
  ]),
};

describe("padLocalId", () => {
  it("pads numeric localIds to the padding width", () => {
    expect(padLocalId("66", 3)).toBe("066");
    expect(padLocalId("1", 3)).toBe("001");
  });

  it("leaves non-numeric localIds untouched", () => {
    expect(padLocalId("1a", 3)).toBe("1a");
    expect(padLocalId("TG01", 3)).toBe("TG01");
  });
});

describe("planCardDocId", () => {
  it("keeps a canonical docId", () => {
    expect(planCardDocId("MEP-066", CTX)).toEqual({ kind: "keep" });
  });

  it("flags a short-padded localId as mis-keyed", () => {
    expect(planCardDocId("MEP-66", CTX)).toEqual({
      kind: "mis-keyed",
      canonical: "MEP-066",
      liveCode: "MEP",
      localId: "66",
    });
  });

  it("resolves a tcgdexId key to its liveCode", () => {
    expect(planCardDocId("sv08-001", CTX)).toEqual({
      kind: "mis-keyed",
      canonical: "SSP-001",
      liveCode: "SSP",
      localId: "001",
    });
  });

  it("resolves a tcgdexId key with a short localId", () => {
    expect(planCardDocId("me02.5-1", CTX)).toEqual({
      kind: "mis-keyed",
      canonical: "ASC-001",
      liveCode: "ASC",
      localId: "1",
    });
  });

  it("returns unknown-key for an unrecognized key", () => {
    expect(planCardDocId("XYZ-001", CTX)).toEqual({ kind: "unknown-key", key: "XYZ" });
  });

  it("returns unknown-key for a docId without a dash", () => {
    expect(planCardDocId("MEP", CTX)).toEqual({ kind: "unknown-key", key: "MEP" });
  });
});

describe("decideDedupeAction", () => {
  it("deletes when the canonical doc exists with the same name", () => {
    expect(decideDedupeAction("Tyrantrum", true, "Tyrantrum")).toEqual({ kind: "delete" });
  });

  it("rewrites when the canonical doc does not exist", () => {
    expect(decideDedupeAction("Tyrantrum", false, undefined)).toEqual({ kind: "rewrite" });
  });

  it("reports a conflict when names differ", () => {
    expect(decideDedupeAction("Tyrantrum", true, "Excadrill")).toEqual({ kind: "conflict" });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/logic test -- --grep "card-dedupe"`
Expected: FAIL — cannot find module `./plan.js`.

- [ ] **Step 3: Write the pure implementation**

Create `packages/logic/src/card-dedupe/plan.ts`:

```ts
/**
 * Card docId dedupe planning — pure classification for the one-off
 * dedupe-card-docids script.
 *
 * The canonical card docId is `${liveCode}-${padStart(localId, paddingWidth)}`.
 * Historical projection runs produced two kinds of stale docIds that this
 * module detects so the script can delete or rewrite them:
 *
 *  - Padding duplicates: keyed by liveCode but with an unpadded localId
 *    (e.g. `MEP-66` instead of `MEP-066`).
 *  - tcgdexId-keyed docs: keyed by the set's tcgdex id instead of its liveCode
 *    (e.g. `sv08-001` instead of `SSP-001`).
 */

export interface CardDocIdContext {
  /** Every known liveCode (the Firestore `sets` doc IDs). */
  readonly liveCodes: ReadonlySet<string>;
  /** liveCode → the set's collector-number padding width. */
  readonly paddingWidthByLiveCode: ReadonlyMap<string, number>;
  /** tcgdexId → liveCode (from the `sets` docs' `tcgdexId` field). */
  readonly tcgdexToLiveCode: ReadonlyMap<string, string>;
}

export type CardDocIdPlan =
  | { readonly kind: "keep" }
  | { readonly key: string; readonly kind: "unknown-key" }
  | {
      readonly canonical: string;
      readonly kind: "mis-keyed";
      readonly liveCode: string;
      readonly localId: string;
    };

export type DedupeDecision =
  | { readonly kind: "delete" }
  | { readonly kind: "rewrite" }
  | { readonly kind: "conflict" };

export const DEFAULT_PADDING_WIDTH = 3;

/** Zero-pad a numeric localId to the set's padding width; leave non-numeric ids untouched. */
export function padLocalId(localId: string, paddingWidth: number): string {
  return /^\d+$/.test(localId) ? localId.padStart(paddingWidth, "0") : localId;
}

/** Classify a card docId against the set catalog. */
export function planCardDocId(docId: string, ctx: CardDocIdContext): CardDocIdPlan {
  const parts = docId.split("-");
  if (parts.length !== 2 || parts[0] === "" || parts[1] === "") {
    return { kind: "unknown-key", key: docId };
  }
  const key = parts[0];
  const localId = parts[1];

  const liveCode = ctx.liveCodes.has(key) ? key : ctx.tcgdexToLiveCode.get(key);
  if (liveCode === undefined) {
    return { kind: "unknown-key", key };
  }

  const paddingWidth = ctx.paddingWidthByLiveCode.get(liveCode) ?? DEFAULT_PADDING_WIDTH;
  const canonical = `${liveCode}-${padLocalId(localId, paddingWidth)}`;

  if (canonical === docId) {
    return { kind: "keep" };
  }
  return { kind: "mis-keyed", canonical, liveCode, localId };
}

/**
 * Decide delete-vs-rewrite-vs-conflict for a mis-keyed doc, given whether its
 * canonical doc already exists and what name that canonical doc carries.
 */
export function decideDedupeAction(
  thisName: string,
  canonicalExists: boolean,
  canonicalName: string | undefined,
): DedupeDecision {
  if (!canonicalExists) return { kind: "rewrite" };
  if (canonicalName === thisName) return { kind: "delete" };
  return { kind: "conflict" };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/logic test -- --grep "card-dedupe"`
Expected: PASS (10 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/logic/src/card-dedupe/plan.ts packages/logic/src/card-dedupe/plan.test.ts
git commit -m "feat(logic): add card docId dedupe planning functions"
```

---

## Task 2: Export the module

**Files:**
- Create: `packages/logic/src/card-dedupe/index.ts`
- Modify: `packages/logic/src/index.ts`

- [ ] **Step 1: Create the index**

Create `packages/logic/src/card-dedupe/index.ts`:

```ts
export {
  DEFAULT_PADDING_WIDTH,
  decideDedupeAction,
  padLocalId,
  planCardDocId,
  type CardDocIdContext,
  type CardDocIdPlan,
  type DedupeDecision,
} from "./plan.js";
```

- [ ] **Step 2: Register in the package index**

In `packages/logic/src/index.ts`, add (keeping the existing `export *` lines sorted alphabetically):

```ts
export * from "./card-dedupe/index.js";
```

Place it between `./card-registry/index.js` and `./deck-audit/index.js` (after the `card-function` and `card-registry` lines, before `deck-audit`).

- [ ] **Step 3: Verify**

Run: `pnpm --filter @pokedojo/logic typecheck && pnpm --filter @pokedojo/logic test -- --grep "card-dedupe"`
Expected: both pass.

- [ ] **Step 4: Commit**

```bash
git add packages/logic/src/card-dedupe/index.ts packages/logic/src/index.ts
git commit -m "feat(logic): export card-dedupe planning functions"
```

---

## Task 3: The dedupe script

**Files:**
- Create: `apps/ingest/src/scripts/dedupe-card-docids.ts`

- [ ] **Step 1: Write the script**

Create `apps/ingest/src/scripts/dedupe-card-docids.ts`:

```ts
/**
 * One-off reconciliation for the Firestore `cards` collection.
 *
 * Deletes or rewrites docs whose docId is not the canonical
 * `${liveCode}-${padStart(localId, paddingWidth)}` form (padding duplicates
 * and tcgdexId-keyed stale docs). Idempotent — safe to re-run.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/dedupe-card-docids.ts --dry-run
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/dedupe-card-docids.ts
 */
import { Effect, Logger, LogLevel } from "effect";

import { FirestoreClient, FirestoreClientLive } from "@pokedojo/db";
import { decideDedupeAction, DEFAULT_PADDING_WIDTH, planCardDocId, type CardDocIdContext } from "@pokedojo/logic";

const PAGE_SIZE = 1000;
const BATCH_LIMIT = 450;

interface SetCatalog {
  readonly liveCodes: ReadonlySet<string>;
  readonly paddingWidthByLiveCode: ReadonlyMap<string, number>;
  readonly tcgdexToLiveCode: ReadonlyMap<string, string>;
}

function readSetCatalog(db: FirebaseFirestore.Firestore): Effect.Effect<SetCatalog, Error> {
  return Effect.tryPromise({
    catch: (cause) => new Error(`Failed to read sets: ${String(cause)}`),
    try: async () => {
      const snap = await db.collection("sets").get();
      const liveCodes = new Set<string>();
      const paddingWidthByLiveCode = new Map<string, number>();
      const tcgdexToLiveCode = new Map<string, string>();
      for (const doc of snap.docs) {
        const data = doc.data();
        const liveCode = doc.id;
        liveCodes.add(liveCode);
        if (typeof data.paddingWidth === "number") {
          paddingWidthByLiveCode.set(liveCode, data.paddingWidth);
        }
        if (typeof data.tcgdexId === "string") {
          tcgdexToLiveCode.set(data.tcgdexId, liveCode);
        }
      }
      return { liveCodes, paddingWidthByLiveCode, tcgdexToLiveCode };
    },
  });
}

const program = Effect.gen(function* () {
  const dryRun = process.argv.includes("--dry-run");
  const { db } = yield* FirestoreClient;

  const catalog = yield* readSetCatalog(db);
  const ctx: CardDocIdContext = {
    liveCodes: catalog.liveCodes,
    paddingWidthByLiveCode: catalog.paddingWidthByLiveCode,
    tcgdexToLiveCode: catalog.tcgdexToLiveCode,
  };

  const counts = { conflict: 0, deleted: 0, kept: 0, rewritten: 0, unknown: 0 };
  let scanned = 0;
  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | undefined;

  type PendingOp = {
    readonly type: "delete" | "set";
    readonly ref: FirebaseFirestore.DocumentReference;
    readonly data?: FirebaseFirestore.DocumentData;
  };

  const commitBatch = (ops: readonly PendingOp[]) =>
    Effect.tryPromise({
      catch: (cause) => new Error(`Batch commit failed: ${String(cause)}`),
      try: async () => {
        if (ops.length === 0) return;
        const batch = db.batch();
        for (const op of ops) {
          if (op.type === "delete") batch.delete(op.ref);
          else batch.set(op.ref, op.data ?? {});
        }
        await batch.commit();
      },
    });

  let pending: PendingOp[] = [];
  const flush = () => {
    const ops = pending;
    pending = [];
    return commitBatch(ops);
  };

  for (;;) {
    const query = lastDoc === undefined
      ? db.collection("cards").orderBy("__name__").limit(PAGE_SIZE)
      : db.collection("cards").orderBy("__name__").startAfter(lastDoc).limit(PAGE_SIZE);
    const snap = yield* Effect.tryPromise({
      catch: (cause) => new Error(`Cards scan failed: ${String(cause)}`),
      try: () => query.get(),
    });
    if (snap.size === 0) break;

    for (const doc of snap.docs) {
      scanned++;
      const plan = planCardDocId(doc.id, ctx);

      if (plan.kind === "keep") {
        counts.kept++;
        continue;
      }
      if (plan.kind === "unknown-key") {
        counts.unknown++;
        yield* Effect.logWarning(`[dedupe] unknown key: ${doc.id}`);
        continue;
      }

      // plan.kind === "mis-keyed"
      const canonicalRef = db.collection("cards").doc(plan.canonical);
      const canonicalSnap = yield* Effect.tryPromise({
        catch: (cause) => new Error(`Failed to read ${plan.canonical}: ${String(cause)}`),
        try: () => canonicalRef.get(),
      });

      const thisName = typeof doc.data().name === "string" ? doc.data().name : "";
      const canonicalName = canonicalSnap.exists && typeof canonicalSnap.data()?.name === "string"
        ? canonicalSnap.data()?.name
        : undefined;
      const decision = decideDedupeAction(thisName, canonicalSnap.exists, canonicalName);

      if (decision.kind === "conflict") {
        counts.conflict++;
        yield* Effect.logWarning(`[dedupe] conflict (names differ): ${doc.id} vs ${plan.canonical}`);
        continue;
      }
      if (decision.kind === "delete") {
        counts.deleted++;
        yield* Effect.logInfo(`[dedupe] delete ${doc.id} (canonical ${plan.canonical} exists)`);
        if (!dryRun) pending.push({ type: "delete", ref: doc.ref });
        continue;
      }
      // rewrite
      counts.rewritten++;
      yield* Effect.logInfo(`[dedupe] rewrite ${doc.id} -> ${plan.canonical}`);
      if (!dryRun) {
        pending.push({ type: "delete", ref: doc.ref });
        pending.push({ type: "set", ref: canonicalRef, data: doc.data() });
      }
    }

    if (pending.length >= BATCH_LIMIT) {
      yield* flush();
    }
    lastDoc = snap.docs[snap.docs.length - 1];
  }

  yield* flush();

  yield* Effect.logInfo(
    `[dedupe] done${dryRun ? " [DRY RUN]" : ""}: scanned=${scanned} kept=${counts.kept} ` +
    `deleted=${counts.deleted} rewritten=${counts.rewritten} conflicts=${counts.conflict} unknown=${counts.unknown}`,
  );
});

Effect.runPromise(
  program.pipe(
    Effect.provide(FirestoreClientLive),
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Info),
  ),
).then(
  () => process.exit(0),
  (err: unknown) => {
    process.stderr.write(`dedupe failed: ${String(err)}\n`);
    process.exit(1);
  },
);
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @pokedojo/ingest typecheck`
Expected: exit 0 (no `as` assertions — `doc.data()` already returns `FirebaseFirestore.DocumentData | undefined`, matching `PendingOp["data"]`).

- [ ] **Step 3: Dry run against production**

Run: `cd apps/ingest && npx tsx src/scripts/dedupe-card-docids.ts --dry-run`
Expected: a summary line `deleted=N rewritten=M conflicts=C unknown=U`. Confirm `N` ≈ 4,499 (2,262 padding + 2,237 tcgdexId) and `unknown` ≈ 0, `conflicts` = 0. If any of these look off (e.g. large `conflicts` or `unknown`), STOP and investigate before the real run.

- [ ] **Step 4: Real run**

Run: `cd apps/ingest && npx tsx src/scripts/dedupe-card-docids.ts`
Expected: same summary without `[DRY RUN]`; card count drops toward 20,682.

- [ ] **Step 5: Verify in Firestore**

Run:
```bash
cd apps/ingest && npx tsx -e "
import { getDb } from '@pokedojo/db';
(async () => {
  const db = getDb();
  for (const id of ['MEP-66','MEP-066','TEF-60','TEF-060','ASC-1','ASC-001','sv08-001','SSP-001']) {
    const d = await db.collection('cards').doc(id).get();
    console.log(id, d.exists ? 'EXISTS' : 'absent');
  }
})();
"
```
Expected: `MEP-66`, `TEF-60`, `ASC-1`, `sv08-001` absent; `MEP-066`, `TEF-060`, `ASC-001`, `SSP-001` present.

- [ ] **Step 6: Commit**

```bash
git add apps/ingest/src/scripts/dedupe-card-docids.ts
git commit -m "feat(ingest): add card docId dedupe script"
```

---

## Self-Review

- **Spec coverage:** §2 delete-short-padded + rewrite-fallback + dry-run + resumable (idempotent batch commits) all covered; the tcgdexId-keyed stale category is additionally covered.
- **Placeholders:** none — every step has complete code.
- **Type consistency:** `planCardDocId`, `padLocalId`, `decideDedupeAction`, `CardDocIdContext`, `CardDocIdPlan`, `DedupeDecision` names match across tasks.
