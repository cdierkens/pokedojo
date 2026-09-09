import { Effect, Layer, Schema } from "effect";

import { decodeFirestoreDocs } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { classifyFirestoreError } from "./errors.js";
import { MatchupBaselineQueries } from "./matchup-baselines.js";

const COLLECTION = "matchup_baselines";

const MatchupBaselineDocSchema = Schema.Struct({
  archetype: Schema.String,
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  matchCount: Schema.Number,
  opponentArchetype: Schema.String,
  winPct: Schema.Number,
});

const decodeDocs = decodeFirestoreDocs(MatchupBaselineDocSchema);

export const makeMatchupBaselineQueries = (db: FirebaseFirestore.Firestore): MatchupBaselineQueries => ({
  listForArchetype: (archetype) =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError("matchupBaselines.listForArchetype", err),
        try: () => db.collection(COLLECTION).where("archetype", "==", archetype).get(),
      });
      const baselines = yield* decodeDocs({
        collection: COLLECTION,
        docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
        operation: "matchupBaselines.listForArchetype",
      });
      return [...baselines].sort((a, b) => a.opponentArchetype.localeCompare(b.opponentArchetype));
    }),
});

export const MatchupBaselineQueriesLive = Layer.effect(
  MatchupBaselineQueries,
  Effect.map(FirestoreClient, ({ db }) => makeMatchupBaselineQueries(db)),
);

export const MatchupBaselineQueriesLayer = Layer.provide(
  MatchupBaselineQueriesLive,
  FirestoreClientLive,
);
