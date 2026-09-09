import { BeltSchema, KataSchema, UserBeltProgressSchema } from '@pokedojo/types';
import { Effect, Layer } from 'effect';

import { decodeFirestoreDoc, decodeFirestoreDocOrFail, decodeFirestoreDocs } from '../decode.js';
import { FirestoreClientLive } from '../firestore-client.js';
import { ScopedDb, ScopedDbLive } from '../scoped-db.js';
import {
  BeltNotFoundError,
  classifyFirestoreError,
  DojoQueries,
  KataNotFoundError,
} from './dojo.js';

const decodeBeltOrFail = decodeFirestoreDocOrFail(BeltSchema);
const decodeBelts = decodeFirestoreDocs(BeltSchema);
const decodeKataOrFail = decodeFirestoreDocOrFail(KataSchema);
const decodeKatas = decodeFirestoreDocs(KataSchema);
const decodeProgress = decodeFirestoreDoc(UserBeltProgressSchema);

export const makeDojoQueries = (scopedDb: ScopedDb): DojoQueries => ({
  loadBelt: (slug: string) =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError('loadBelt', err),
        try: () => scopedDb.scopedCollection('belts')
          .where('slug', '==', slug)
          .limit(1)
          .get(),
      });
      if (snapshot.empty) return yield* Effect.fail(new BeltNotFoundError(slug));
      return yield* decodeBeltOrFail({
        collection: 'belts',
        docId: snapshot.docs[0].id,
        operation: 'loadBelt',
        raw: snapshot.docs[0].data(),
      });
    }).pipe(Effect.withSpan('db.dojo.loadBelt', { attributes: { 'db.dojo.slug': slug } })),

  loadBelts: () =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError('loadBelts', err),
        try: () => scopedDb.scopedCollection('belts')
          .where('order', '>', 0)
          .orderBy('order')
          .get(),
      });
      return yield* decodeBelts({
        collection: 'belts',
        docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
        operation: 'loadBelts',
      });
    }).pipe(Effect.withSpan('db.dojo.loadBelts')),

  loadKata: (slug: string) =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError('loadKata', err),
        try: () => scopedDb.scopedCollection('katas')
          .where('slug', '==', slug)
          .limit(1)
          .get(),
      });
      if (snapshot.empty) return yield* Effect.fail(new KataNotFoundError(slug));
      return yield* decodeKataOrFail({
        collection: 'katas',
        docId: snapshot.docs[0].id,
        operation: 'loadKata',
        raw: snapshot.docs[0].data(),
      });
    }).pipe(Effect.withSpan('db.dojo.loadKata', { attributes: { 'db.dojo.slug': slug } })),

  loadKatasByBelt: (beltSlug: string) =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError('loadKatasByBelt', err),
        try: () => scopedDb.scopedCollection('katas')
          .where('beltSlug', '==', beltSlug)
          .orderBy('order')
          .get(),
      });
      return yield* decodeKatas({
        collection: 'katas',
        docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
        operation: 'loadKatasByBelt',
      });
    }).pipe(Effect.withSpan('db.dojo.loadKatasByBelt', { attributes: { 'db.dojo.beltSlug': beltSlug } })),

  loadProgress: (sessionId: string, beltSlug: string) =>
    Effect.gen(function* () {
      const docId = `${sessionId}_${beltSlug}`;
      const doc = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError('loadProgress', err),
        try: () => scopedDb.scopedCollection('user_belt_progress').doc(docId).get(),
      });
      if (!doc.exists) return null;
      return yield* decodeProgress({
        collection: 'user_belt_progress',
        docId,
        operation: 'loadProgress',
        raw: doc.data(),
      });
    }).pipe(Effect.withSpan('db.dojo.loadProgress', { attributes: { 'db.dojo.beltSlug': beltSlug } })),

  saveProgress: (sessionId: string, beltSlug: string, progress) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('saveProgress', err),
      try: async () => {
        await scopedDb.scopedCollection('user_belt_progress')
          .doc(`${sessionId}_${beltSlug}`)
          .set(
            { ...progress, lastActivityAt: new Date().toISOString() },
            { merge: true },
          );
      },
    }).pipe(Effect.withSpan('db.dojo.saveProgress', { attributes: { 'db.dojo.beltSlug': beltSlug } })),
});

export const DojoQueriesLayer = Layer.effect(
  DojoQueries,
  Effect.gen(function* () {
    const scopedDb = yield* ScopedDb;
    return makeDojoQueries(scopedDb);
  }),
);

export const DojoQueriesLive = DojoQueriesLayer.pipe(
  Layer.provide(ScopedDbLive),
  Layer.provide(FirestoreClientLive),
);
