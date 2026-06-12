import { Schema as S } from 'effect';
import { Effect, Layer } from 'effect';

import { BeltSchema, KataSchema, UserBeltProgressSchema } from '@pokedojo/types';

import { FirestoreClientLive } from '../firestore-client.js';
import { ScopedDb, ScopedDbLive } from '../scoped-db.js';
import {
  BeltNotFoundError,
  classifyFirestoreError,
  DojoQueries,
  KataNotFoundError,
} from './dojo.js';

const decodeBelt = S.decodeUnknownSync(BeltSchema, { onExcessProperty: 'ignore' });
const decodeKata = S.decodeUnknownSync(KataSchema, { onExcessProperty: 'ignore' });
const decodeProgress = S.decodeUnknownSync(UserBeltProgressSchema, { onExcessProperty: 'ignore' });

export const makeDojoQueries = (scopedDb: ScopedDb): DojoQueries => ({
  loadBelt: (slug: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('loadBelt', err),
      try: async () => {
        const snapshot = await scopedDb.scopedCollection('belts')
          .where('slug', '==', slug)
          .limit(1)
          .get();
        if (snapshot.empty) return { exists: false as const };
        return { data: snapshot.docs[0].data(), exists: true as const };
      },
    }).pipe(
      Effect.flatMap((result) => {
        if (!result.exists) return Effect.fail(new BeltNotFoundError(slug));
        return Effect.succeed(decodeBelt(result.data));
      }),
      Effect.withSpan('db.dojo.loadBelt', { attributes: { 'db.dojo.slug': slug } }),
    ),

  loadBelts: () =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('loadBelts', err),
      try: async () => {
        const snapshot = await scopedDb.scopedCollection('belts')
          .where('order', '>', 0)
          .orderBy('order')
          .get();
        return snapshot.docs.map((doc) => decodeBelt(doc.data()));
      },
    }).pipe(Effect.withSpan('db.dojo.loadBelts')),

  loadKata: (slug: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('loadKata', err),
      try: async () => {
        const snapshot = await scopedDb.scopedCollection('katas')
          .where('slug', '==', slug)
          .limit(1)
          .get();
        if (snapshot.empty) return { exists: false as const };
        return { data: snapshot.docs[0].data(), exists: true as const };
      },
    }).pipe(
      Effect.flatMap((result) => {
        if (!result.exists) return Effect.fail(new KataNotFoundError(slug));
        return Effect.succeed(decodeKata(result.data));
      }),
      Effect.withSpan('db.dojo.loadKata', { attributes: { 'db.dojo.slug': slug } }),
    ),

  loadKatasByBelt: (beltSlug: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('loadKatasByBelt', err),
      try: async () => {
        const snapshot = await scopedDb.scopedCollection('katas')
          .where('beltSlug', '==', beltSlug)
          .orderBy('order')
          .get();
        return snapshot.docs.map((doc) => decodeKata(doc.data()));
      },
    }).pipe(Effect.withSpan('db.dojo.loadKatasByBelt', { attributes: { 'db.dojo.beltSlug': beltSlug } })),

  loadProgress: (sessionId: string, beltSlug: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('loadProgress', err),
      try: async () => {
        const doc = await scopedDb.scopedCollection('user_belt_progress')
          .doc(`${sessionId}_${beltSlug}`)
          .get();
        if (!doc.exists) return null;
        return doc.data() ? decodeProgress(doc.data()) : null;
      },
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
