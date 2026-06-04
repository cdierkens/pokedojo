/**
 * Newsletter query service — Live Firestore implementation.
 *
 * Queries `newsletter_editions` collection directly (no ScopedDb env-scoping).
 */
import { Effect, Layer } from 'effect';

import { FirestoreClient, FirestoreClientLive } from '../firestore-client.js';
import { decodeEditionDoc } from '../newsletter-schema.js';
import { EditionNotFoundError, NewsletterQueries } from './newsletter.js';
import {
  classifyFirestoreError,
  type FirestoreInfraError,
} from './scenarios.js';

const COLLECTION = 'newsletter_editions';

function classifyAsQueryError(operation: string, err: unknown): FirestoreInfraError {
  return classifyFirestoreError(operation, err);
}

export const makeNewsletterQueries = (db: FirebaseFirestore.Firestore): NewsletterQueries => ({
  getEdition: (id: string) =>
    Effect.tryPromise({
      catch: (err) => classifyAsQueryError('getEdition', err),
      try: async () => db.collection(COLLECTION).doc(id).get(),
    }).pipe(
      Effect.flatMap((doc) =>
        doc.exists
          ? Effect.succeed(decodeEditionDoc({ ...doc.data(), id: doc.id }))
          : Effect.fail(new EditionNotFoundError(id)),
      ),
    ),

  listEditions: () =>
    Effect.tryPromise({
      catch: (err) => classifyAsQueryError('listEditions', err),
      try: async () => {
        const snapshot = await db.collection(COLLECTION)
          .orderBy('generatedAt', 'desc')
          .limit(50)
          .get();
        return snapshot.docs.map((doc) => decodeEditionDoc({ ...doc.data(), id: doc.id }));
      },
    }),

  updateEditionStatus: (id: string, status: "approved" | "sending" | "sent", sentAt?: string) =>
    Effect.tryPromise({
      catch: (err) => classifyAsQueryError('updateEditionStatus', err),
      try: async () => {
        const update: Record<string, string> = { status };
        if (sentAt) update.sentAt = sentAt;
        await db.collection(COLLECTION).doc(id).update(update);
      },
    }),
});

export const NewsletterQueriesLayer = Layer.effect(
  NewsletterQueries,
  Effect.gen(function* () {
    const { db } = yield* FirestoreClient;
    return makeNewsletterQueries(db);
  }),
);

export const NewsletterQueriesLive = NewsletterQueriesLayer.pipe(
  Layer.provide(FirestoreClientLive),
);
