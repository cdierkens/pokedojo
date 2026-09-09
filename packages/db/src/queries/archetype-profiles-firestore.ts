import { Effect, Layer, Schema } from "effect";

import { decodeFirestoreDocs } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { ArchetypeProfileQueries } from "./archetype-profiles.js";
import { classifyFirestoreError } from "./errors.js";

const COLLECTION = "archetype_profiles";

const CoreCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  category: Schema.Literal("energy", "pokemon", "trainer"),
  name: Schema.String,
  weightedInclusion: Schema.Number,
});

const VariableCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  inclusion: Schema.Number,
  name: Schema.String,
});

const ArchetypeProfileDocSchema = Schema.Struct({
  archetype: Schema.String,
  coreCards: Schema.Array(CoreCardSchema),
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  parentArchetype: Schema.optionalWith(Schema.String, { default: () => "" }),
  signatureCards: Schema.Array(Schema.String),
  totalWeightedLists: Schema.Number,
  variableCards: Schema.Array(VariableCardSchema),
  variantName: Schema.optionalWith(Schema.String, { default: () => "" }),
});

const decodeDocs = decodeFirestoreDocs(ArchetypeProfileDocSchema);

export const makeArchetypeProfileQueries = (db: FirebaseFirestore.Firestore): ArchetypeProfileQueries => ({
  listAll: () =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError("archetypeProfiles.listAll", err),
        try: () => db.collection(COLLECTION).get(),
      });
      return yield* decodeDocs({
        collection: COLLECTION,
        docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
        operation: "archetypeProfiles.listAll",
      });
    }),
});

export const ArchetypeProfileQueriesLive = Layer.effect(
  ArchetypeProfileQueries,
  Effect.map(FirestoreClient, ({ db }) => makeArchetypeProfileQueries(db)),
);

export const ArchetypeProfileQueriesLayer = Layer.provide(
  ArchetypeProfileQueriesLive,
  FirestoreClientLive,
);
