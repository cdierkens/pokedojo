import { Effect, Layer, Schema } from "effect";

import type { ArchetypeProfileDoc } from "./archetype-profiles.js";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { ArchetypeProfileQueries } from "./archetype-profiles.js";
import { classifyFirestoreError } from "./errors.js";

const COLLECTION = "archetype_profiles";

// Schema for validating Firestore docs
const ClusterCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  category: Schema.Literal("energy", "pokemon", "trainer"),
  name: Schema.String,
  weightedInclusion: Schema.Number,
});

const LabeledClusterSchema = Schema.Struct({
  avgInclusion: Schema.Number,
  cards: Schema.Array(ClusterCardSchema),
  id: Schema.String,
  role: Schema.NullOr(Schema.String),
});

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
  clusters: Schema.Array(LabeledClusterSchema),
  coreCards: Schema.Array(CoreCardSchema),
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  signatureCards: Schema.Array(Schema.String),
  totalWeightedLists: Schema.Number,
  variableCards: Schema.Array(VariableCardSchema),
});

const decodeProfile = Schema.decodeUnknownEither(ArchetypeProfileDocSchema, { onExcessProperty: "ignore" });

export const makeArchetypeProfileQueries = (db: FirebaseFirestore.Firestore): ArchetypeProfileQueries => ({
  listAll: () =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("archetypeProfiles.listAll", err),
      try: async () => {
        const snapshot = await db.collection(COLLECTION).get();
        const profiles: ArchetypeProfileDoc[] = [];

        for (const doc of snapshot.docs) {
          const result = decodeProfile(doc.data());
          if (result._tag === "Right") {
            profiles.push(result.right);
          }
        }

        return profiles;
      },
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
