import type { GlossaryDoc } from "@pokedojo/types";

import { GlossaryDocSchema } from "@pokedojo/types";
import { Effect, Layer, Schema as S } from "effect";

import type { GlossaryQueryError, ListOptions, SearchOptions } from "./glossary.js";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import {
  classifyFirestoreError,
  FirestoreUnknownError,
} from "./errors.js";
import { GlossaryNotFoundError, GlossaryQueries } from "./glossary.js";

const COLLECTION = "glossary";

const CONFIDENCE_ORDER = ["extracted", "draft", "verified", "curated"] as const;

const decodeGlossaryDoc = S.decodeUnknownSync(GlossaryDocSchema, { onExcessProperty: "ignore" });

/** Safely decode a Firestore doc, returning null for invalid docs */
function safeDecodeGlossaryDoc(raw: unknown): GlossaryDoc | null {
  const result = S.decodeUnknownEither(GlossaryDocSchema, { onExcessProperty: "ignore" })(raw);
  return result._tag === "Right" ? result.right : null;
}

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
      return decodeGlossaryDoc(result);
    }).pipe(Effect.withSpan("db.glossary.getById", { attributes: { "db.glossary.id": id } })),

  list: (opts?: ListOptions) =>
    Effect.tryPromise({
      catch: (err) => classifyGlossaryError("glossary.list", err),
      try: async () => {
        let query: FirebaseFirestore.Query = db.collection(COLLECTION);

        if (opts?.category) {
          query = query.where("categories", "array-contains", opts.category);
        }

        if (opts?.minConfidence) {
          const minIdx = CONFIDENCE_ORDER.indexOf(opts.minConfidence);
          const allowedValues = CONFIDENCE_ORDER.slice(minIdx);
          query = query.where("confidence", "in", allowedValues);
        }

        const snapshot = await query.get();
        const docs = snapshot.docs
          .map((doc) => safeDecodeGlossaryDoc(doc.data()))
          .filter((d): d is GlossaryDoc => d !== null);

        // Sort client-side to avoid requiring a composite index
        docs.sort((a, b) => b.weight - a.weight);

        if (opts?.limit) {
          return docs.slice(0, opts.limit);
        }
        return docs;
      },
    }).pipe(Effect.withSpan("db.glossary.list")),

  search: (queryText: string, opts?: SearchOptions) =>
    Effect.tryPromise({
      catch: (err) => classifyGlossaryError("glossary.search", err),
      try: async () => {
        let query: FirebaseFirestore.Query = db.collection(COLLECTION);

        if (opts?.minConfidence) {
          const minIdx = CONFIDENCE_ORDER.indexOf(opts.minConfidence);
          const allowedValues = CONFIDENCE_ORDER.slice(minIdx);
          query = query.where("confidence", "in", allowedValues);
        }

        const snapshot = await query.get();
        const allDocs = snapshot.docs
          .map((doc) => safeDecodeGlossaryDoc(doc.data()))
          .filter((d): d is GlossaryDoc => d !== null);

        if (!queryText.trim()) return allDocs;

        const q = queryText.toLowerCase();
        return allDocs.filter((doc) =>
          doc.name.toLowerCase().includes(q) ||
          doc.aliases.some((a) => a.toLowerCase().includes(q)) ||
          doc.definition.toLowerCase().includes(q) ||
          doc.categories.some((c) => c.toLowerCase().includes(q)),
        );
      },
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
