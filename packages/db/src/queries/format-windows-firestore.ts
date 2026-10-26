import { FormatWindowDocSchema } from "@pokedojo/types";
import { Effect, Layer, Option } from "effect";

import { decodeFirestoreDoc } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { classifyFirestoreError } from "./errors.js";
import { FormatWindowQueries } from "./format-windows.js";

const COLLECTION = "format_windows";
const decodeDoc = decodeFirestoreDoc(FormatWindowDocSchema);

export const makeFormatWindowQueries = (
  db: FirebaseFirestore.Firestore,
): FormatWindowQueries => ({
  getCurrent: (rulesetId) =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (error) => classifyFirestoreError("formatWindow.getCurrent", error),
        try: () => db.collection(COLLECTION).doc(rulesetId).get(),
      });
      if (!snapshot.exists) return Option.none();

      const doc = yield* decodeDoc({
        collection: COLLECTION,
        docId: rulesetId,
        operation: "formatWindow.getCurrent",
        raw: snapshot.data(),
      });
      return doc === null ? Option.none() : Option.some(doc);
    }),
});

export const FormatWindowQueriesLive = Layer.effect(
  FormatWindowQueries,
  Effect.map(FirestoreClient, ({ db }) => makeFormatWindowQueries(db)),
);

export const FormatWindowQueriesLayer = Layer.provide(
  FormatWindowQueriesLive,
  FirestoreClientLive,
);
