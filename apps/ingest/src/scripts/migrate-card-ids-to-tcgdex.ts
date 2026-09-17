/**
 * One-shot migration from live-code card/set doc ids to TCGdex card/set doc ids.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts --dry-run
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts
 */
import { Storage } from "@google-cloud/storage";
import { FirestoreClient, FirestoreClientLive } from "@pokedojo/db";
import { MigrationMappingError, planCardIdMigration } from "@pokedojo/logic";
import { Effect, Logger, LogLevel, Schema } from "effect";

const PAGE_SIZE = 1000;
const BATCH_LIMIT = 450;
const EMBEDDINGS_BUCKET = process.env.EMBEDDINGS_BUCKET;
const EMBEDDINGS_OBJECT = "card-embeddings/standard.json";

interface Counts {
  rewritten: number;
  skipped: number;
  unmapped: number;
}

interface PendingOp {
  readonly data?: FirebaseFirestore.DocumentData;
  readonly ref: FirebaseFirestore.DocumentReference;
  readonly type: "delete" | "set";
}

const EmbeddingsBlobSchema = Schema.Struct({
  dimensions: Schema.Number,
  generatedAt: Schema.String,
  vectors: Schema.Record({ key: Schema.String, value: Schema.Array(Schema.Number) }),
  version: Schema.Number,
});

function buildCardMap(
  db: FirebaseFirestore.Firestore,
  dryRun: boolean,
): Effect.Effect<{ readonly counts: Counts; readonly map: ReadonlyMap<string, string> }, Error | MigrationMappingError> {
  return Effect.gen(function* () {
    const docs = yield* readAllDocs(db, "cards");
    const map = new Map<string, string>();
    const counts = emptyCounts();
    for (const doc of docs) {
      const planned = yield* planCardIdMigration(doc.id, doc.data()).pipe(Effect.either);
      if (planned._tag === "Left") {
        counts.unmapped++;
        if (dryRun) return yield* Effect.fail(planned.left);
        yield* Effect.logWarning(`[migrate] skip cards/${doc.id}: ${planned.left.reason}`);
        continue;
      }
      map.set(doc.id, planned.right);
      if (doc.id === planned.right) counts.skipped++;
      else counts.rewritten++;
    }
    return { counts, map };
  });
}

function commitBatch(
  db: FirebaseFirestore.Firestore,
  ops: readonly PendingOp[],
): Effect.Effect<void, Error> {
  return Effect.tryPromise({
    catch: (cause) => new Error(`Batch commit failed: ${String(cause)}`),
    try: async () => {
      if (ops.length === 0) return;
      const batch = db.batch();
      for (const op of ops) {
        if (op.type === "delete") batch.delete(op.ref);
        else batch.set(op.ref, op.data ?? {}, { merge: true });
      }
      await batch.commit();
    },
  });
}

function emptyCounts(): Counts {
  return { rewritten: 0, skipped: 0, unmapped: 0 };
}

function readAllDocs(
  db: FirebaseFirestore.Firestore,
  collection: string,
): Effect.Effect<readonly FirebaseFirestore.QueryDocumentSnapshot[], Error> {
  return Effect.gen(function* () {
    const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | undefined;
    for (;;) {
      const query = lastDoc === undefined
        ? db.collection(collection).orderBy("__name__").limit(PAGE_SIZE)
        : db.collection(collection).orderBy("__name__").startAfter(lastDoc).limit(PAGE_SIZE);
      const snap = yield* Effect.tryPromise({
        catch: (cause) => new Error(`Failed to scan ${collection}: ${String(cause)}`),
        try: () => query.get(),
      });
      if (snap.size === 0) break;
      docs.push(...snap.docs);
      lastDoc = snap.docs[snap.docs.length - 1];
    }
    return docs;
  });
}

function rewriteCards(
  db: FirebaseFirestore.Firestore,
  map: ReadonlyMap<string, string>,
  dryRun: boolean,
): Effect.Effect<Counts, Error> {
  return Effect.gen(function* () {
    const docs = yield* readAllDocs(db, "cards");
    const counts = emptyCounts();
    let pending: PendingOp[] = [];
    const flush = Effect.gen(function* () {
      const ops = pending;
      pending = [];
      if (!dryRun) yield* commitBatch(db, ops);
    });

    for (const doc of docs) {
      const nextId = map.get(doc.id);
      if (nextId === undefined) {
        counts.unmapped++;
        continue;
      }
      if (nextId === doc.id) {
        counts.skipped++;
        continue;
      }
      counts.rewritten++;
      pending.push({ data: doc.data(), ref: db.collection("cards").doc(nextId), type: "set" });
      pending.push({ ref: doc.ref, type: "delete" });
      if (pending.length >= BATCH_LIMIT) yield* flush;
    }
    yield* flush;
    return counts;
  });
}

function rewriteEmbeddings(
  map: ReadonlyMap<string, string>,
  dryRun: boolean,
): Effect.Effect<Counts, Error> {
  return Effect.gen(function* () {
    const counts = emptyCounts();
    if (EMBEDDINGS_BUCKET === undefined || EMBEDDINGS_BUCKET === "") {
      counts.skipped++;
      yield* Effect.logWarning("[migrate] EMBEDDINGS_BUCKET is not set; skipping embeddings blob");
      return counts;
    }
    const storage = new Storage();
    const file = storage.bucket(EMBEDDINGS_BUCKET).file(EMBEDDINGS_OBJECT);
    const raw = yield* Effect.tryPromise({
      catch: (cause) => new Error(`Failed to download embeddings: ${String(cause)}`),
      try: async () => {
        const [buf] = await file.download();
        return buf.toString("utf8");
      },
    });
    const parsed = yield* Effect.try({
      catch: (cause) => new Error(`Invalid embeddings JSON: ${String(cause)}`),
      try: (): unknown => JSON.parse(raw),
    });
    const blob = yield* Schema.decodeUnknown(EmbeddingsBlobSchema)(parsed).pipe(
      Effect.mapError((cause) => new Error(`Invalid embeddings blob: ${String(cause)}`)),
    );

    const vectors: Record<string, readonly number[]> = {};
    for (const [oldId, vector] of Object.entries(blob.vectors)) {
      const nextId = map.get(oldId);
      if (nextId === undefined) {
        counts.unmapped++;
        continue;
      }
      vectors[nextId] = vector;
      if (nextId === oldId) counts.skipped++;
      else counts.rewritten++;
    }

    if (!dryRun) {
      yield* Effect.tryPromise({
        catch: (cause) => new Error(`Failed to upload embeddings: ${String(cause)}`),
        try: () => file.save(JSON.stringify({ ...blob, generatedAt: new Date().toISOString(), vectors }, null, 2), {
          contentType: "application/json",
        }),
      });
    }
    return counts;
  });
}

function rewriteMappedCollection(
  db: FirebaseFirestore.Firestore,
  collection: "card_functions" | "card_roles",
  map: ReadonlyMap<string, string>,
  dryRun: boolean,
): Effect.Effect<Counts, Error> {
  return Effect.gen(function* () {
    const docs = yield* readAllDocs(db, collection);
    const counts = emptyCounts();
    let pending: PendingOp[] = [];
    const flush = Effect.gen(function* () {
      const ops = pending;
      pending = [];
      if (!dryRun) yield* commitBatch(db, ops);
    });

    for (const doc of docs) {
      const nextId = map.get(doc.id);
      if (nextId === undefined) {
        counts.unmapped++;
        continue;
      }
      if (nextId === doc.id) {
        counts.skipped++;
        continue;
      }
      counts.rewritten++;
      pending.push({ data: { ...doc.data(), cardId: nextId }, ref: db.collection(collection).doc(nextId), type: "set" });
      pending.push({ ref: doc.ref, type: "delete" });
      if (pending.length >= BATCH_LIMIT) yield* flush;
    }
    yield* flush;
    return counts;
  });
}

function rewriteSets(
  db: FirebaseFirestore.Firestore,
  dryRun: boolean,
): Effect.Effect<Counts, Error> {
  return Effect.gen(function* () {
    const docs = yield* readAllDocs(db, "sets");
    const counts = emptyCounts();
    let pending: PendingOp[] = [];
    const flush = Effect.gen(function* () {
      const ops = pending;
      pending = [];
      if (!dryRun) yield* commitBatch(db, ops);
    });

    for (const doc of docs) {
      const data = doc.data();
      const tcgdexId = typeof data.tcgdexId === "string" ? data.tcgdexId : undefined;
      if (tcgdexId === undefined || tcgdexId === "" || tcgdexId === doc.id) {
        counts.skipped++;
        continue;
      }
      counts.rewritten++;
      pending.push({ data, ref: db.collection("sets").doc(tcgdexId), type: "set" });
      pending.push({ ref: doc.ref, type: "delete" });
      if (pending.length >= BATCH_LIMIT) yield* flush;
    }
    yield* flush;
    return counts;
  });
}

const program = Effect.gen(function* () {
  const dryRun = process.argv.includes("--dry-run");
  const { db } = yield* FirestoreClient;

  const cardsMap = yield* buildCardMap(db, dryRun);
  const reports = {
    card_functions: emptyCounts(),
    card_roles: emptyCounts(),
    cards: cardsMap.counts,
    embeddings: emptyCounts(),
    sets: emptyCounts(),
  };

  reports.sets = yield* rewriteSets(db, dryRun);
  reports.cards = yield* rewriteCards(db, cardsMap.map, dryRun);
  reports.card_functions = yield* rewriteMappedCollection(db, "card_functions", cardsMap.map, dryRun);
  reports.card_roles = yield* rewriteMappedCollection(db, "card_roles", cardsMap.map, dryRun);
  reports.embeddings = yield* rewriteEmbeddings(cardsMap.map, dryRun);

  yield* Effect.logInfo(`[migrate] done${dryRun ? " [DRY RUN]" : ""}: ${JSON.stringify(reports)}`);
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
    process.stderr.write(`migration failed: ${String(err)}\n`);
    process.exit(1);
  },
);
