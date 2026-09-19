/**
 * CardFunctionQueries Firestore implementation.
 */
import type { CardFunctionEntry, CardFunctions } from "@pokedojo/types";

import { CardFunctionsSchema } from "@pokedojo/types";
import { Effect, Layer } from "effect";

import type { CardFunctionQueries } from "./card-functions.js";
import type { FirestoreInfraError } from "./errors.js";

import { decodeFirestoreDoc, decodeFirestoreDocs } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { CardFunctionQueries as CardFunctionQueriesTag } from "./card-functions.js";
import { classifyFirestoreError } from "./errors.js";

const COLLECTION = "card_functions";
const GET_FOR_CARDS_CONCURRENCY = 10;

const decodeDoc = decodeFirestoreDoc(CardFunctionsSchema);
const decodeDocs = decodeFirestoreDocs(CardFunctionsSchema);

export function makeCardFunctionQueries(
  db: FirebaseFirestore.Firestore,
): CardFunctionQueries {
  const readOne = (
    operation: string,
    cardId: string,
  ): Effect.Effect<CardFunctions | null, FirestoreInfraError> =>
    Effect.gen(function* () {
      const snap = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError(operation, err),
        try: () => db.collection(COLLECTION).doc(cardId).get(),
      });
      if (!snap.exists) return null;
      return yield* decodeDoc({
        collection: COLLECTION,
        docId: cardId,
        operation,
        raw: snap.data(),
      });
    });

  return {
    findByFunction: (fn, limit) =>
      Effect.tryPromise({
        catch: (err) => classifyFirestoreError("cardFunctions.findByFunction", err),
        try: async () => {
          const snapshot = await db.collection(COLLECTION)
            .where("functions", "array-contains", fn)
            .get();
          const ids = snapshot.docs.map((d) => d.id);
          return limit === undefined ? ids : ids.slice(0, limit);
        },
      }),

    getForCard: (cardId) => readOne("cardFunctions.getForCard", cardId),

    getForCards: (cardIds) =>
      Effect.gen(function* () {
        const unique = [...new Set(cardIds)];
        if (unique.length === 0) return new Map<string, readonly CardFunctionEntry[]>();
        const docs = yield* Effect.all(
          unique.map((id) => readOne("cardFunctions.getForCards", id)),
          { concurrency: GET_FOR_CARDS_CONCURRENCY },
        );
        const map = new Map<string, readonly CardFunctionEntry[]>();
        for (let i = 0; i < unique.length; i++) {
          const doc = docs[i];
          const id = unique[i];
          if (doc !== null && id !== undefined) map.set(id, doc.entries);
        }
        return map;
      }),

    listAll: () =>
      Effect.gen(function* () {
        const snapshot = yield* Effect.tryPromise({
          catch: (err) => classifyFirestoreError("cardFunctions.listAll", err),
          try: () => db.collection(COLLECTION).get(),
        });
        const docs = yield* decodeDocs({
          collection: COLLECTION,
          docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
          operation: "cardFunctions.listAll",
        });
        return new Map(docs.map((doc) => [doc.cardId, doc.entries]));
      }).pipe(Effect.withSpan("db.cardFunctions.listAll")),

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
          try: () => db.collection(COLLECTION).get(),
        });
        const docs = yield* decodeDocs({
          collection: COLLECTION,
          docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
          operation: "cardFunctions.listLowConfidence",
        });
        const out = docs.filter((doc) => doc.entries.some((e) => e.confidence < threshold));
        return limit === undefined ? out : out.slice(0, limit);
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
