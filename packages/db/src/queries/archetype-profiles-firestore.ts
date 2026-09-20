import { ArchetypeProfileSchema } from "@pokedojo/types";
import { Effect, Layer } from "effect";

import { decodeFirestoreDocs } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { ArchetypeProfileQueries } from "./archetype-profiles.js";
import { classifyFirestoreError } from "./errors.js";

const COLLECTION = "archetype_profiles";

const decodeDocs = decodeFirestoreDocs(ArchetypeProfileSchema);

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
