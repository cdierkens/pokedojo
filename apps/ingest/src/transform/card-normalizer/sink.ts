/**
 * Card Normalizer Sink — writes normalized card and set documents to Firestore.
 *
 * Collections: `cards` (doc ID: {LIVE_CODE}-{localId}) and `sets` (doc ID: {liveCode})
 * Uses batched writes for efficiency (500 ops per batch max in Firestore).
 */
import { Context, Effect, Layer } from "effect";

import type { PipelineSink, SinkContext, SinkResult } from "../types.js";
import type { NormalizedDoc } from "./pass-normalize.js";

import { SinkWriteError } from "../errors.js";

// ---------------------------------------------------------------------------
// Firestore client dependency
// ---------------------------------------------------------------------------

export interface CardNormalizerFirestoreClient {
  readonly db: FirebaseFirestore.Firestore;
}

export const CardNormalizerFirestoreClient = Context.GenericTag<CardNormalizerFirestoreClient>(
  "@pokedojo/CardNormalizerFirestoreClient",
);

// ---------------------------------------------------------------------------
// Sink implementation
// ---------------------------------------------------------------------------

const BATCH_SIZE = 450; // Stay under Firestore 500 op limit

function makeCardNormalizerSink(db: FirebaseFirestore.Firestore): PipelineSink {
  return {
    write: (outputs: readonly unknown[], _ctx: SinkContext) =>
      Effect.gen(function* () {
        const docs = outputs.filter(
          (o): o is NormalizedDoc =>
            typeof o === "object" && o !== null && "collection" in o && "docId" in o,
        );

        let written = 0;

        // Process in batches
        for (let i = 0; i < docs.length; i += BATCH_SIZE) {
          const chunk = docs.slice(i, i + BATCH_SIZE);
          const batch = db.batch();

          for (const doc of chunk) {
            const { collection, docId, ...data } = doc;
            const ref = db.collection(collection).doc(docId);
            batch.set(ref, { ...data, updatedAt: new Date().toISOString() }, { merge: true });
          }

          yield* Effect.tryPromise({
            catch: (cause) =>
              new SinkWriteError({
                cause,
                collection: "cards/sets",
                message: `Batch write failed at offset ${i}: ${cause instanceof Error ? cause.message : String(cause)}`,
              }),
            try: () => batch.commit(),
          });

          written += chunk.length;
        }

        const setCount = docs.filter((d) => d.collection === "sets").length;
        const cardCount = docs.filter((d) => d.collection === "cards").length;

        yield* Effect.logInfo(
          `[card-normalizer sink] Wrote ${setCount} sets + ${cardCount} cards to Firestore`,
        );

        return { collection: "cards+sets", documentsWritten: written } satisfies SinkResult;
      }),
  };
}

// ---------------------------------------------------------------------------
// Layer
// ---------------------------------------------------------------------------

export const CardNormalizerSinkLive = Layer.effect(
  Context.GenericTag<PipelineSink>("@pokedojo/CardNormalizerSink"),
  Effect.map(CardNormalizerFirestoreClient, (client) => makeCardNormalizerSink(client.db)),
);

/** Construct the card normalizer sink directly (for pipeline definition) */
export function createCardNormalizerSink(db: FirebaseFirestore.Firestore): PipelineSink {
  return makeCardNormalizerSink(db);
}
