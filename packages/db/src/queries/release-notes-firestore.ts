/**
 * Release notes query service — Live Firestore implementation.
 *
 * Reads and writes the `release_notes` collection directly.
 */
import { Effect, Layer } from 'effect';

import { decodeFirestoreDocOrFail, decodeFirestoreDocs } from '../decode.js';
import { FirestoreClient, FirestoreClientLive } from '../firestore-client.js';
import { ReleaseNoteDocSchema } from '../release-notes-schema.js';
import { classifyFirestoreError } from './errors.js';
import {
  ReleaseNoteAlreadyPublishedError,
  ReleaseNoteNotFoundError,
  ReleaseNotePublishConflictError,
  ReleaseNotesQueries,
} from './release-notes.js';

const COLLECTION = 'release_notes';

const decodeNote = decodeFirestoreDocOrFail(ReleaseNoteDocSchema);
const decodeNotes = decodeFirestoreDocs(ReleaseNoteDocSchema);

export interface ReleaseNotesDb {
  readonly collection: (name: string) => {
    readonly doc: (id: string) => ReleaseNotesDocRef;
    readonly orderBy: (field: string, direction: 'desc') => {
      readonly limit: (count: number) => {
        readonly get: () => Promise<{
          readonly docs: readonly { readonly data: () => Record<string, unknown> | undefined; readonly id: string }[];
        }>;
      };
    };
  };
  readonly runTransaction: <T>(fn: (transaction: ReleaseNotesTransaction) => Promise<T>) => Promise<T>;
}

export interface ReleaseNotesDocRef {
  get(): Promise<ReleaseNotesSnapshot>;
  set(data: Record<string, unknown>): Promise<unknown>;
  update(data: Record<string, unknown>): Promise<unknown>;
}

/**
 * Minimal DB seam so tests can mock Firestore without real SDK types.
 * `FirebaseFirestore.Firestore` satisfies it structurally.
 */
export interface ReleaseNotesSnapshot {
  data(): Record<string, unknown> | undefined;
  readonly exists: boolean;
  readonly id: string;
}

export interface ReleaseNotesTransaction {
  get(ref: ReleaseNotesDocRef): Promise<ReleaseNotesSnapshot>;
  set(ref: ReleaseNotesDocRef, data: Record<string, unknown>): unknown;
  update(ref: ReleaseNotesDocRef, data: Record<string, unknown>): unknown;
}

export const makeReleaseNotesQueries = (db: ReleaseNotesDb): ReleaseNotesQueries => ({
  getNote: (tag: string) =>
    Effect.gen(function* () {
      const doc = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError('getNote', err),
        try: async () => db.collection(COLLECTION).doc(tag).get(),
      });
      if (!doc.exists) return yield* Effect.fail(new ReleaseNoteNotFoundError(tag));
      return yield* decodeNote({
        collection: COLLECTION,
        docId: tag,
        operation: 'getNote',
        raw: { ...doc.data(), id: doc.id },
      });
    }).pipe(Effect.withSpan('db.releaseNotes.getNote', { attributes: { 'db.releaseNotes.id': tag } })),

  listNotes: () =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError('listNotes', err),
        try: async () =>
          db.collection(COLLECTION)
            .orderBy('generatedAt', 'desc')
            .limit(50)
            .get(),
      });
      return yield* decodeNotes({
        collection: COLLECTION,
        docs: snapshot.docs.map((doc) => ({ data: { ...doc.data(), id: doc.id }, id: doc.id })),
        operation: 'listNotes',
      });
    }).pipe(Effect.withSpan('db.releaseNotes.listNotes')),

  publishNote: (tag: string, publishedAt: string) =>
    Effect.gen(function* () {
      const result = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError('publishNote', err),
        try: () =>
          db.runTransaction(async (transaction) => {
            const ref = db.collection(COLLECTION).doc(tag);
            const snapshot = await transaction.get(ref);
            if (!snapshot.exists) return { kind: 'missing' as const };
            if (snapshot.data()?.status === 'published') return { kind: 'conflict' as const };
            transaction.update(ref, { publishedAt, status: 'published' });
            return { kind: 'published' as const };
          }),
      });
      if (result.kind === 'missing') {
        return yield* Effect.fail(new ReleaseNoteNotFoundError(tag));
      }
      if (result.kind === 'conflict') {
        return yield* Effect.fail(
          new ReleaseNotePublishConflictError({
            message: `Release note "${tag}" is already published.`,
            tag,
          }),
        );
      }
    }).pipe(
      Effect.withSpan('db.releaseNotes.publishNote', { attributes: { 'db.releaseNotes.id': tag } }),
    ),

  saveDraft: (doc) =>
    Effect.gen(function* () {
      const result = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError('saveDraft', err),
        try: () =>
          db.runTransaction(async (transaction) => {
            const ref = db.collection(COLLECTION).doc(doc.id);
            const snapshot = await transaction.get(ref);
            if (snapshot.exists && snapshot.data()?.status === 'published') {
              return { kind: 'published' as const };
            }
            transaction.set(ref, {
              generatedAt: doc.generatedAt,
              id: doc.id,
              notes: doc.notes,
              range: doc.range,
              status: 'draft',
            });
            return { kind: 'saved' as const };
          }),
      });
      if (result.kind === 'published') {
        return yield* Effect.fail(new ReleaseNoteAlreadyPublishedError(doc.id));
      }
    }).pipe(
      Effect.withSpan('db.releaseNotes.saveDraft', { attributes: { 'db.releaseNotes.id': doc.id } }),
    ),
});

export const ReleaseNotesQueriesLayer = Layer.effect(
  ReleaseNotesQueries,
  Effect.gen(function* () {
    const { db } = yield* FirestoreClient;
    return makeReleaseNotesQueries(db);
  }),
);

export const ReleaseNotesQueriesLive = ReleaseNotesQueriesLayer.pipe(
  Layer.provide(FirestoreClientLive),
);
