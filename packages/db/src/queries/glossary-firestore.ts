import type { GlossaryDoc } from "@pokedojo/types";

import { GlossaryDocSchema } from "@pokedojo/types";
import { Effect, Layer } from "effect";

import type { GlossaryMetadataPatchEntry, GlossaryQueryError, ListOptions, SearchOptions } from "./glossary.js";

import { decodeFirestoreDocOrFail, decodeFirestoreDocs } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import {
  classifyFirestoreError,
  FirestoreUnknownError,
} from "./errors.js";
import { GlossaryNotFoundError, GlossaryQueries } from "./glossary.js";

const COLLECTION = "glossary";

const CONFIDENCE_ORDER = ["extracted", "draft", "verified", "curated"] as const;

const decodeDoc = decodeFirestoreDocOrFail(GlossaryDocSchema);
const decodeDocs = decodeFirestoreDocs(GlossaryDocSchema);

const FIRESTORE_BATCH_LIMIT = 500;

function classifyGlossaryError(operation: string, err: unknown): GlossaryQueryError {
  const classified = classifyFirestoreError(operation, err);
  switch (classified._tag) {
    case "FirestoreConnectionError":
    case "FirestorePermissionError":
    case "FirestoreUnknownError":
      return classified;
    default:
      return new FirestoreUnknownError(operation, err instanceof Error ? err : new Error(String(err)), {
        database: process.env.FIRESTORE_DATABASE_ID ?? "(default)",
        environment: process.env.POKEDOJO_ENV === "prod" ? "prod" : "dev",
        project: process.env.GOOGLE_CLOUD_PROJECT ?? "pokemon-496719",
      });
  }
}

function parseConfidence(value: unknown): GlossaryDoc["confidence"] | undefined {
  switch (value) {
    case "curated":
    case "draft":
    case "extracted":
    case "verified":
      return value;
    default:
      return undefined;
  }
}

export const makeGlossaryQueries = (db: FirebaseFirestore.Firestore): GlossaryQueries => ({
  batchUpsert: (terms: GlossaryDoc[]) =>
    Effect.tryPromise({
      catch: (err) => classifyGlossaryError("glossary.batchUpsert", err),
      try: async () => {
        for (let i = 0; i < terms.length; i += FIRESTORE_BATCH_LIMIT) {
          const chunk = terms.slice(i, i + FIRESTORE_BATCH_LIMIT);
          const batch = db.batch();
          for (const term of chunk) {
            const ref = db.collection(COLLECTION).doc(term.id);
            batch.set(ref, { ...term }, { merge: true });
          }
          await batch.commit();
        }
        return terms.length;
      },
    }),

  deleteMany: (ids: readonly string[]) =>
    Effect.tryPromise({
      catch: (err) => classifyGlossaryError("glossary.deleteMany", err),
      try: async () => {
        if (ids.length === 0) return 0;
        for (let i = 0; i < ids.length; i += FIRESTORE_BATCH_LIMIT) {
          const chunk = ids.slice(i, i + FIRESTORE_BATCH_LIMIT);
          const batch = db.batch();
          for (const id of chunk) {
            batch.delete(db.collection(COLLECTION).doc(id));
          }
          await batch.commit();
        }
        return ids.length;
      },
    }),

  getById: (id: string) =>
    Effect.gen(function* () {
      const result = yield* Effect.tryPromise({
        catch: (err) => classifyGlossaryError("glossary.getById", err),
        try: async () => {
          const doc = await db.collection(COLLECTION).doc(id).get();
          return doc.exists ? doc.data() : null;
        },
      });
      if (result === null || result === undefined) {
        return yield* Effect.fail(new GlossaryNotFoundError(id));
      }
      return yield* decodeDoc({
        collection: COLLECTION,
        docId: id,
        operation: "glossary.getById",
        raw: result,
      });
    }).pipe(Effect.withSpan("db.glossary.getById", { attributes: { "db.glossary.id": id } })),

  list: (opts?: ListOptions) =>
    Effect.gen(function* () {
      let query: FirebaseFirestore.Query = db.collection(COLLECTION);

      if (opts?.category) {
        query = query.where("categories", "array-contains", opts.category);
      }

      if (opts?.minConfidence) {
        const minIdx = CONFIDENCE_ORDER.indexOf(opts.minConfidence);
        const allowedValues = CONFIDENCE_ORDER.slice(minIdx);
        query = query.where("confidence", "in", allowedValues);
      }

      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyGlossaryError("glossary.list", err),
        try: () => query.get(),
      });
      const docs = yield* decodeDocs({
        collection: COLLECTION,
        docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
        operation: "glossary.list",
      });

      // Sort client-side to avoid requiring a composite index
      const sorted = [...docs].sort((a, b) => b.weight - a.weight);

      return opts?.limit ? sorted.slice(0, opts.limit) : sorted;
    }).pipe(Effect.withSpan("db.glossary.list")),

  listSummaries: () =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyGlossaryError("glossary.listSummaries", err),
        try: () => db.collection(COLLECTION).get(),
      });
      return snapshot.docs.map((doc) => ({
        confidence: parseConfidence(doc.get("confidence")),
        id: doc.id,
      }));
    }).pipe(Effect.withSpan("db.glossary.listSummaries")),

  patchMetadataMany: (entries: readonly GlossaryMetadataPatchEntry[]) =>
    Effect.tryPromise({
      catch: (err) => classifyGlossaryError("glossary.patchMetadataMany", err),
      try: async () => {
        if (entries.length === 0) return 0;
        for (let i = 0; i < entries.length; i += FIRESTORE_BATCH_LIMIT) {
          const chunk = entries.slice(i, i + FIRESTORE_BATCH_LIMIT);
          const batch = db.batch();
          for (const entry of chunk) {
            const ref = db.collection(COLLECTION).doc(entry.id);
            batch.set(ref, { ...entry.metadata }, { merge: true });
          }
          await batch.commit();
        }
        return entries.length;
      },
    }).pipe(Effect.withSpan("db.glossary.patchMetadataMany")),

  search: (queryText: string, opts?: SearchOptions) =>
    Effect.gen(function* () {
      let query: FirebaseFirestore.Query = db.collection(COLLECTION);

      if (opts?.minConfidence) {
        const minIdx = CONFIDENCE_ORDER.indexOf(opts.minConfidence);
        const allowedValues = CONFIDENCE_ORDER.slice(minIdx);
        query = query.where("confidence", "in", allowedValues);
      }

      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyGlossaryError("glossary.search", err),
        try: () => query.get(),
      });
      const allDocs = yield* decodeDocs({
        collection: COLLECTION,
        docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
        operation: "glossary.search",
      });

      if (!queryText.trim()) return [...allDocs];

      const q = queryText.toLowerCase();
      return allDocs.filter((doc) =>
        doc.name.toLowerCase().includes(q) ||
        doc.aliases.some((a) => a.toLowerCase().includes(q)) ||
        doc.definition.toLowerCase().includes(q) ||
        doc.categories.some((c) => c.toLowerCase().includes(q)),
      );
    }),

  upsert: (term: GlossaryDoc) =>
    Effect.tryPromise({
      catch: (err) => classifyGlossaryError("glossary.upsert", err),
      try: async () => {
        await db.collection(COLLECTION).doc(term.id).set(
          { ...term },
          { merge: true },
        );
      },
    }),
});

export const GlossaryQueriesLayer = Layer.effect(
  GlossaryQueries,
  Effect.gen(function* () {
    const { db } = yield* FirestoreClient;
    return makeGlossaryQueries(db);
  }),
);

export const GlossaryQueriesLive = GlossaryQueriesLayer.pipe(
  Layer.provide(FirestoreClientLive),
);
