import { Effect, Layer, Schema } from "effect";

import type { MatchupBaselineDoc } from "./matchup-baselines.js";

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

const decodeBaseline = Schema.decodeUnknownEither(MatchupBaselineDocSchema, { onExcessProperty: "ignore" });

export const makeMatchupBaselineQueries = (db: FirebaseFirestore.Firestore): MatchupBaselineQueries => ({
  listForArchetype: (archetype) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("matchupBaselines.listForArchetype", err),
      try: async () => {
        const snapshot = await db.collection(COLLECTION).where("archetype", "==", archetype).get();
        const baselines: MatchupBaselineDoc[] = [];
        for (const doc of snapshot.docs) {
          const result = decodeBaseline(doc.data());
          if (result._tag === "Right") baselines.push(result.right);
        }
        return baselines.sort((a, b) => a.opponentArchetype.localeCompare(b.opponentArchetype));
      },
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
