/**
 * Newsletter query service — Live Firestore implementation.
 *
 * Queries `newsletter_editions` collection directly (no ScopedDb env-scoping).
 */
import { Effect, Layer } from 'effect';

import { decodeFirestoreDocOrFail, decodeFirestoreDocs } from '../decode.js';
import { FirestoreClient, FirestoreClientLive } from '../firestore-client.js';
import { NewsletterEditionDocSchema } from '../newsletter-schema.js';
import {
  classifyFirestoreError,
  type FirestoreInfraError,
} from './errors.js';
import {
  EditionNotFoundError,
  EditionPublishConflictError,
  EditionStatusConflictError,
  NewsletterQueries,
} from './newsletter.js';

const COLLECTION = 'newsletter_editions';

const decodeEdition = decodeFirestoreDocOrFail(NewsletterEditionDocSchema);
const decodeEditions = decodeFirestoreDocs(NewsletterEditionDocSchema);

function classifyAsQueryError(operation: string, err: unknown): FirestoreInfraError {
  return classifyFirestoreError(operation, err);
}

export const makeNewsletterQueries = (db: FirebaseFirestore.Firestore): NewsletterQueries => {
  const getEdition = (id: string) =>
    Effect.gen(function* () {
      const doc = yield* Effect.tryPromise({
        catch: (err) => classifyAsQueryError('getEdition', err),
        try: async () => db.collection(COLLECTION).doc(id).get(),
      });
      if (!doc.exists) return yield* Effect.fail(new EditionNotFoundError(id));
      return yield* decodeEdition({
        collection: COLLECTION,
        docId: id,
        operation: 'getEdition',
        raw: { ...doc.data(), id: doc.id },
      });
    }).pipe(Effect.withSpan("db.newsletter.getEdition", { attributes: { "db.newsletter.id": id } }));

  const listEditions = () =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyAsQueryError('listEditions', err),
        try: async () => db.collection(COLLECTION)
          .orderBy('generatedAt', 'desc')
          .limit(50)
          .get(),
      });
      return yield* decodeEditions({
        collection: COLLECTION,
        docs: snapshot.docs.map((doc) => ({ data: { ...doc.data(), id: doc.id }, id: doc.id })),
        operation: 'listEditions',
      });
    }).pipe(Effect.withSpan("db.newsletter.listEditions"));

  const updateFields = (
    id: string,
    operation: string,
    data: Record<string, unknown>,
  ) =>
    Effect.tryPromise({
      catch: (err) => classifyAsQueryError(operation, err),
      try: async () => {
        await db.collection(COLLECTION).doc(id).update(data);
      },
    }).pipe(Effect.withSpan(`db.newsletter.${operation}`, { attributes: { "db.newsletter.id": id } }));

  return {
    getEdition,
    listEditions,
    publishEdition: (id, publishedAt) =>
      Effect.gen(function* () {
        const edition = yield* getEdition(id);
        if (edition.publishedAt !== undefined) {
          return yield* Effect.fail(
            new EditionPublishConflictError({
              editionId: id,
              message: `Edition "${id}" is already published at ${edition.publishedAt}.`,
            }),
          );
        }
        if (edition.status === "sending" || edition.status === "sent") {
          return yield* Effect.fail(
            new EditionPublishConflictError({
              editionId: id,
              message: `Edition "${id}" has status "${edition.status}" and cannot be published.`,
            }),
          );
        }
        yield* updateFields(id, "publishEdition", { publishedAt, status: "approved" });
      }),
    setPublishedAt: (id, publishedAt) =>
      updateFields(id, "setPublishedAt", { publishedAt }),
    transitionEditionStatus: (id, expectedStatus, nextStatus, sentAt) =>
      Effect.gen(function* () {
        const result = yield* Effect.tryPromise({
          catch: (err) => classifyAsQueryError('transitionEditionStatus', err),
          try: () =>
            db.runTransaction(async (transaction) => {
              const ref = db.collection(COLLECTION).doc(id);
              const snapshot = await transaction.get(ref);
              if (!snapshot.exists) {
                return { actualStatus: 'missing', kind: 'conflict' as const };
              }
              const rawStatus = snapshot.data()?.status;
              if (rawStatus !== expectedStatus) {
                return {
                  actualStatus: typeof rawStatus === 'string' ? rawStatus : 'missing',
                  kind: 'conflict' as const,
                };
              }
              const update: Record<string, unknown> = { status: nextStatus };
              if (sentAt !== undefined) update.sentAt = sentAt;
              transaction.update(ref, update);
              return { kind: 'updated' as const };
            }),
        });
        if (result.kind === 'conflict') {
          return yield* Effect.fail(
            new EditionStatusConflictError({
              actualStatus: result.actualStatus,
              editionId: id,
              expectedStatus,
            }),
          );
        }
      }).pipe(
        Effect.withSpan("db.newsletter.transitionEditionStatus", {
          attributes: { "db.newsletter.id": id },
        }),
      ),
    updateEditionStatus: (id, status, sentAt) => {
      const update: Record<string, unknown> = { status };
      if (sentAt) update.sentAt = sentAt;
      return updateFields(id, "updateEditionStatus", update);
    },
  };
};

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
