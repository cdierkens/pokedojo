/**
 * CardFunctionQueries Firestore implementation.
 */
import type { CardFunctionEntry, CardFunctions } from "@pokedojo/types";

import { CardFunctionsSchema } from "@pokedojo/types";
import { Effect, Layer, Schema } from "effect";

import type { CardFunctionQueries } from "./card-functions.js";
import type { FirestoreInfraError } from "./errors.js";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { CardFunctionQueries as CardFunctionQueriesTag } from "./card-functions.js";
import { classifyFirestoreError } from "./errors.js";

const COLLECTION = "card_functions";

const decodeDoc = Schema.decodeUnknownEither(CardFunctionsSchema, { onExcessProperty: "ignore" });

export function makeCardFunctionQueries(
  db: FirebaseFirestore.Firestore,
): CardFunctionQueries {
  const readOne = (
    cardId: string,
  ): Effect.Effect<CardFunctions | null, FirestoreInfraError> =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("cardFunctions.getForCard", err),
      try: async () => {
        const snap = await db.collection(COLLECTION).doc(cardId).get();
        if (!snap.exists) return null;
        const decoded = decodeDoc(snap.data());
        return decoded._tag === "Right" ? decoded.right : null;
      },
    });

  return {
    getForCard: (cardId) => readOne(cardId),

    getForCards: (cardIds) =>
      Effect.gen(function* () {
        const unique = [...new Set(cardIds)];
        if (unique.length === 0) return new Map<string, readonly CardFunctionEntry[]>();
        const docs = yield* Effect.all(unique.map((id) => readOne(id)), {
          concurrency: "unbounded",
        });
        const map = new Map<string, readonly CardFunctionEntry[]>();
        for (let i = 0; i < unique.length; i++) {
          const doc = docs[i];
          const id = unique[i];
          if (doc !== null && id !== undefined) map.set(id, doc.entries);
        }
        return map;
      }),

    listLowConfidence: (threshold, limit) =>
      Effect.tryPromise({
        catch: (err) => classifyFirestoreError("cardFunctions.listLowConfidence", err),
        try: async () => {
          const snapshot = await db.collection(COLLECTION).get();
          const out: CardFunctions[] = [];
          for (const doc of snapshot.docs) {
            const decoded = decodeDoc(doc.data());
            if (decoded._tag === "Left") continue;
            const hasLow = decoded.right.entries.some((e) => e.confidence < threshold);
            if (hasLow) out.push(decoded.right);
            if (limit !== undefined && out.length >= limit) break;
          }
          return out;
        },
      }),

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
