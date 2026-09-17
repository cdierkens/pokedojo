/**
 * Migration from live-code card/set doc ids to TCGdex card/set doc ids.
 *
 * Two phases so readers never see a half-migrated store:
 *   copy (default)  — create missing new-keyed docs + re-key embeddings blob;
 *                     old docs stay, existing targets are never overwritten.
 *   --delete-old    — after readers are deployed and verified, delete old docs
 *                     whose new-keyed twin exists. Retryable: the map is derived
 *                     from the still-present old `cards` docs.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts --dry-run
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts --delete-old [--dry-run]
 */
import { Storage } from "@google-cloud/storage";
import { FirestoreClient, FirestoreClientLive } from "@pokedojo/db";
import { findMigrationCollisions, MigrationCollisionError, MigrationMappingError, planCardIdMigration } from "@pokedojo/logic";
import { Effect, Logger, LogLevel, Schema } from "effect";

import type { Counts, DocPlan, MigrationPhase, PlannedOp } from "./migrate-card-ids-plan.js";

import { emptyCounts, planDocOps, planSetOps, remapEmbeddings } from "./migrate-card-ids-plan.js";

const PAGE_SIZE = 1000;
const BATCH_LIMIT = 450;
const EMBEDDINGS_BUCKET = process.env.EMBEDDINGS_BUCKET;
const EMBEDDINGS_OBJECT = "card-embeddings/standard.json";

type Collection = "card_functions" | "card_roles" | "cards" | "sets";

interface RunOptions {
  readonly dryRun: boolean;
  readonly phase: MigrationPhase;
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
): Effect.Effect<{ readonly counts: Counts; readonly map: ReadonlyMap<string, string> }, Error | MigrationCollisionError | MigrationMappingError> {
  return Effect.gen(function* () {
    const docs = yield* readAllDocs(db, "cards");
    const map = new Map<string, string>();
    const counts = emptyCounts();
    const failures: MigrationMappingError[] = [];
    for (const doc of docs) {
      const planned = yield* planCardIdMigration(doc.id, doc.data()).pipe(Effect.either);
      if (planned._tag === "Left") {
        counts.unmapped++;
        failures.push(planned.left);
        yield* Effect.logWarning(`[migrate] unmapped cards/${doc.id}: ${planned.left.reason}`);
        continue;
      }
      map.set(doc.id, planned.right);
      if (doc.id === planned.right) counts.skipped++;
      else counts.rewritten++;
    }
    // Dry-run reports every unmapped doc, then refuses; live runs skip them.
    if (dryRun && failures.length > 0) return yield* Effect.fail(failures[0]!);
    // Two legacy docs claiming one new id would be resolved by batch order — refuse.
    const collisions = findMigrationCollisions(map);
    if (collisions.length > 0) return yield* Effect.fail(new MigrationCollisionError({ collisions }));
    return { counts, map };
  });
}

function commitOps(
  db: FirebaseFirestore.Firestore,
  collection: Collection,
  ops: readonly PlannedOp[],
  dryRun: boolean,
): Effect.Effect<void, Error> {
  return Effect.gen(function* () {
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const chunk = ops.slice(i, i + BATCH_LIMIT);
      if (dryRun) continue;
      yield* Effect.tryPromise({
        catch: (cause) => new Error(`Batch commit on ${collection} failed: ${String(cause)}`),
        try: async () => {
          const batch = db.batch();
          for (const op of chunk) {
            const ref = db.collection(collection).doc(op.docId);
            if (op.type === "delete") batch.delete(ref);
            else batch.set(ref, op.data);
          }
          await batch.commit();
        },
      });
    }
  });
}

function readAllDocs(
  db: FirebaseFirestore.Firestore,
  collection: Collection,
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

/** Plan every doc in a collection with one scan, then commit in batches. */
function rewriteCollection(
  db: FirebaseFirestore.Firestore,
  collection: Collection,
  options: RunOptions,
  plan: (doc: FirebaseFirestore.QueryDocumentSnapshot, targetExists: (docId: string) => boolean) => DocPlan,
): Effect.Effect<Counts, Error> {
  return Effect.gen(function* () {
    const docs = yield* readAllDocs(db, collection);
    const existing = new Set(docs.map((doc) => doc.id));
    const targetExists = (docId: string) => existing.has(docId);
    const counts = emptyCounts();
    const ops: PlannedOp[] = [];
    for (const doc of docs) {
      const planned = plan(doc, targetExists);
      counts[planned.outcome]++;
      ops.push(...planned.ops);
    }
    yield* commitOps(db, collection, ops, options.dryRun);
    return counts;
  });
}

function rewriteEmbeddings(
  map: ReadonlyMap<string, string>,
  options: RunOptions,
): Effect.Effect<Counts, Error> {
  return Effect.gen(function* () {
    const counts = emptyCounts();
    if (options.phase === "delete-old") return counts;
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

    const remapped = remapEmbeddings(blob.vectors, map);
    if (!options.dryRun) {
      yield* Effect.tryPromise({
        catch: (cause) => new Error(`Failed to upload embeddings: ${String(cause)}`),
        try: () => file.save(
          JSON.stringify({ ...blob, generatedAt: new Date().toISOString(), vectors: remapped.vectors }, null, 2),
          { contentType: "application/json" },
        ),
      });
    }
    return remapped.counts;
  });
}

const program = Effect.gen(function* () {
  const options: RunOptions = {
    dryRun: process.argv.includes("--dry-run"),
    phase: process.argv.includes("--delete-old") ? "delete-old" : "copy",
  };
  const { db } = yield* FirestoreClient;

  const cardsMap = yield* buildCardMap(db, options.dryRun);
  const byCardId = (stampCardId: boolean) =>
    (doc: FirebaseFirestore.QueryDocumentSnapshot, targetExists: (docId: string) => boolean) =>
      planDocOps(options.phase, doc.id, doc.data(), cardsMap.map, targetExists, { stampCardId });

  const reports = {
    card_functions: yield* rewriteCollection(db, "card_functions", options, byCardId(true)),
    card_roles: yield* rewriteCollection(db, "card_roles", options, byCardId(false)),
    cards: yield* rewriteCollection(db, "cards", options, byCardId(false)),
    embeddings: yield* rewriteEmbeddings(cardsMap.map, options),
    mapping: cardsMap.counts,
    sets: yield* rewriteCollection(db, "sets", options, (doc, targetExists) =>
      planSetOps(options.phase, doc.id, doc.data(), targetExists)),
  };

  yield* Effect.logInfo(
    `[migrate] ${options.phase} done${options.dryRun ? " [DRY RUN]" : ""}: ${JSON.stringify(reports)}`,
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
    process.stderr.write(`migration failed: ${String(err)}\n`);
    process.exit(1);
  },
);
