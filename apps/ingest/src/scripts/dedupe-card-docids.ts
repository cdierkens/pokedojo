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
import { FirestoreClient, FirestoreClientLive } from "@pokedojo/db";
import { type CardDocIdContext, decideDedupeAction, planCardDocId } from "@pokedojo/logic";
import { Effect, Logger, LogLevel } from "effect";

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

  interface PendingOp {
    readonly data?: FirebaseFirestore.DocumentData;
    readonly ref: FirebaseFirestore.DocumentReference;
    readonly type: "delete" | "set";
  }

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
        if (!dryRun) pending.push({ ref: doc.ref, type: "delete" });
        continue;
      }
      // rewrite
      counts.rewritten++;
      yield* Effect.logInfo(`[dedupe] rewrite ${doc.id} -> ${plan.canonical}`);
      if (!dryRun) {
        pending.push({ ref: doc.ref, type: "delete" });
        pending.push({ data: doc.data(), ref: canonicalRef, type: "set" });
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
