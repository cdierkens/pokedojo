import { Effect, Layer, Schema } from "effect";

import { decodeFirestoreDocOrFail } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { classifyFirestoreError } from "./errors.js";
import { SetCatalogQueries } from "./set-catalog.js";

const COLLECTION = "sets";
const OPERATION = "setCatalog.listAll";

const SetDocSchema = Schema.Struct({
  cardCount: Schema.Number,
  era: Schema.String,
  liveCode: Schema.String,
  name: Schema.String,
  paddingWidth: Schema.Number,
  releaseDate: Schema.NullOr(Schema.String),
  tcgdexId: Schema.String,
});

const decodeSet = decodeFirestoreDocOrFail(SetDocSchema);

export const makeSetCatalogQueries = (db: FirebaseFirestore.Firestore): SetCatalogQueries => ({
  listAll: () =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError(OPERATION, err),
        try: () => db.collection(COLLECTION).get(),
      });
      return yield* Effect.all(
        snapshot.docs.map((doc) =>
          decodeSet({ collection: COLLECTION, docId: doc.id, operation: OPERATION, raw: doc.data() }).pipe(
            Effect.map((set) => ({ ...set, id: doc.id })),
          ),
        ),
        { concurrency: "unbounded" },
      );
    }),
});

export const SetCatalogQueriesLive = Layer.effect(
  SetCatalogQueries,
  Effect.map(FirestoreClient, ({ db }) => makeSetCatalogQueries(db)),
);

export const SetCatalogQueriesLayer = Layer.provide(SetCatalogQueriesLive, FirestoreClientLive);
