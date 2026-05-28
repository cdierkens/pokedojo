/**
 * Newsletter Sink — writes completed NewsletterEdition to Firestore.
 *
 * Collection: `newsletter_editions`
 * Document ID: edition.id (date-based, e.g., "2026-05-28")
 */
import { Context, Effect, Layer } from "effect";

import type { NewsletterEdition } from "../../summarize/types.js";
import type { PipelineSink, SinkContext, SinkResult } from "../types.js";

import { SinkWriteError } from "../errors.js";

// ---------------------------------------------------------------------------
// Firestore client dependency
// ---------------------------------------------------------------------------

export interface NewsletterFirestoreClient {
  readonly db: FirebaseFirestore.Firestore;
}

export const NewsletterFirestoreClient = Context.GenericTag<NewsletterFirestoreClient>(
  "@pokedojo/NewsletterFirestoreClient",
);

// ---------------------------------------------------------------------------
// Sink implementation
// ---------------------------------------------------------------------------

const COLLECTION = "newsletter_editions";

function makeNewsletterSink(db: FirebaseFirestore.Firestore): PipelineSink {
  return {
    write: (outputs: readonly unknown[], _ctx: SinkContext) =>
      Effect.gen(function* () {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Pipeline guarantees NewsletterEdition[] output from write pass
        const editions = outputs as readonly NewsletterEdition[];
        let written = 0;

        for (const edition of editions) {
          yield* Effect.tryPromise({
            catch: (cause) =>
              new SinkWriteError({
                cause,
                collection: COLLECTION,
                message: `Failed to write edition ${edition.id}`,
              }),
            try: async () => {
              await db.collection(COLLECTION).doc(edition.id).set({
                createdAt: new Date().toISOString(),
                generatedAt: edition.generatedAt,
                id: edition.id,
                intro: edition.intro,
                sections: JSON.parse(JSON.stringify(edition.sections)),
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

export const NewsletterSinkLive = Layer.effect(
  Context.GenericTag<PipelineSink>("@pokedojo/NewsletterSink"),
  Effect.map(NewsletterFirestoreClient, (client) => makeNewsletterSink(client.db)),
);

/** Construct the newsletter sink directly (for pipeline definition) */
export function createNewsletterSink(db: FirebaseFirestore.Firestore): PipelineSink {
  return makeNewsletterSink(db);
}
