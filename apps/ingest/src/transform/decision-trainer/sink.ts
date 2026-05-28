/**
 * Decision Trainer Sink — writes ProReplayScenario to Firestore.
 *
 * Collection: `scenarios`
 * Document ID: `{gymSlug}/{slug}` (e.g., "play-like-a-pro/moffitt-vs-phelan-t5")
 */
import { Context, Effect, Layer } from "effect";

import type { PipelineSink, SinkContext, SinkResult } from "../types.js";

import { SinkWriteError } from "../errors.js";

// ---------------------------------------------------------------------------
// Firestore client dependency
// ---------------------------------------------------------------------------

export interface DecisionTrainerFirestoreClient {
  readonly db: FirebaseFirestore.Firestore;
}

export const DecisionTrainerFirestoreClient = Context.GenericTag<DecisionTrainerFirestoreClient>(
  "@pokedojo/DecisionTrainerFirestoreClient",
);

// ---------------------------------------------------------------------------
// Sink implementation
// ---------------------------------------------------------------------------

const COLLECTION = "scenarios";

interface ScenarioLike {
  readonly gymSlug: string;
  readonly slug: string;
}

function makeDecisionTrainerSink(db: FirebaseFirestore.Firestore): PipelineSink {
  return {
    write: (outputs: readonly unknown[], _ctx: SinkContext) =>
      Effect.gen(function* () {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Pipeline guarantees ScenarioLike[] output from pro-replay pass
        const scenarios = outputs as readonly ScenarioLike[];
        let written = 0;

        for (const scenario of scenarios) {
          const docId = `${scenario.gymSlug}/${scenario.slug}`;
          yield* Effect.tryPromise({
            catch: (cause) =>
              new SinkWriteError({
                cause,
                collection: COLLECTION,
                message: `Failed to write scenario ${docId}`,
              }),
            try: async () => {
              await db.collection(COLLECTION).doc(docId).set({
                ...JSON.parse(JSON.stringify(scenario)),
                createdAt: new Date().toISOString(),
                status: "draft",
              });
            },
          });
          written += 1;
        }

        return { collection: COLLECTION, documentsWritten: written } satisfies SinkResult;
      }),
  };
}

// ---------------------------------------------------------------------------
// Layer
// ---------------------------------------------------------------------------

export const DecisionTrainerSinkLive = Layer.effect(
  Context.GenericTag<PipelineSink>("@pokedojo/DecisionTrainerSink"),
  Effect.map(DecisionTrainerFirestoreClient, (client) => makeDecisionTrainerSink(client.db)),
);

/** Construct the decision trainer sink directly (for pipeline definition) */
export function createDecisionTrainerSink(db: FirebaseFirestore.Firestore): PipelineSink {
  return makeDecisionTrainerSink(db);
}
