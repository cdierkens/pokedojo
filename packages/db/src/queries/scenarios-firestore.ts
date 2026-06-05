import { Effect, Layer } from 'effect';

import { FirestoreClientLive } from '../firestore-client.js';
import { decodeScenarioDoc, decodeUserProgressDoc } from '../schemas.js';
import { ScopedDb, ScopedDbLive } from '../scoped-db.js';
import { classifyFirestoreError } from './errors.js';
import {
  ScenarioNotFoundError,
  ScenarioQueries,
} from './scenarios.js';

const getDbContext = () => ({
  database: process.env.FIRESTORE_DATABASE_ID ?? "(default)",
  environment: process.env.POKEDOJO_ENV === 'prod' ? 'prod' : 'dev',
  project: process.env.GOOGLE_CLOUD_PROJECT ?? "pokemon-496719",
});

export const makeScenarioQueries = (scopedDb: ScopedDb): ScenarioQueries => ({
  loadByGym: (gymSlug: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('loadByGym', err),
      try: async () => {
        const isProd = process.env.POKEDOJO_ENV === 'prod';
        let query = scopedDb.scopedCollection('scenarios')
          .where('gymSlug', '==', gymSlug);

        if (isProd) {
          query = query.where('status', '==', 'approved');
        } else {
          query = query.where('status', 'in', ['approved', 'draft']);
        }

        const snapshot = await query
          .orderBy('difficulty')
          .orderBy('generatedAt', 'desc')
          .get();
        return snapshot.docs.map((doc) => decodeScenarioDoc({
          ...doc.data(),
          _id: doc.id,
        }));
      },
    }).pipe(Effect.withSpan("db.scenarios.loadByGym", { attributes: { "db.scenarios.gymSlug": gymSlug } })),

  loadBySlug: (slug: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('loadBySlug', err),
      try: async () => {
        const snapshot = await scopedDb.scopedCollection('scenarios')
          .where('slug', '==', slug)
          .limit(1)
          .get();
        if (snapshot.empty) {
          return { exists: false as const };
        }
        return { doc: snapshot.docs[0], exists: true as const };
      },
    }).pipe(
      Effect.flatMap((result) => {
        if (!result.exists) {
          return Effect.fail(new ScenarioNotFoundError(slug, getDbContext()));
        }
        return Effect.succeed(decodeScenarioDoc({ ...result.doc.data(), _id: result.doc.id }));
      }),
      Effect.withSpan("db.scenarios.loadBySlug", { attributes: { "db.scenarios.slug": slug } }),
    ),

  loadProgress: (sessionId: string, scenarioSlug: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('loadProgress', err),
      try: async () => {
        const doc = await scopedDb.scopedCollection('user_progress').doc(`${sessionId}_${scenarioSlug}`).get();
        if (!doc.exists) return null;
        return doc.data() ? decodeUserProgressDoc(doc.data()) : null;
      },
    }).pipe(Effect.withSpan("db.scenarios.loadProgress", { attributes: { "db.scenarios.slug": scenarioSlug } })),

  loadRawBySlug: (slug: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('loadRawBySlug', err),
      try: async () => {
        const snapshot = await scopedDb.scopedCollection('scenarios')
          .where('slug', '==', slug)
          .limit(1)
          .get();
        if (snapshot.empty) {
          return { exists: false as const };
        }
        return { doc: snapshot.docs[0], exists: true as const };
      },
    }).pipe(
      Effect.flatMap((result) => {
        if (!result.exists) {
          return Effect.fail(new ScenarioNotFoundError(slug, getDbContext()));
        }
        return Effect.succeed(Object.fromEntries(Object.entries({ ...result.doc.data(), _id: result.doc.id })));
      }),
      Effect.withSpan("db.scenarios.loadRawBySlug", { attributes: { "db.scenarios.slug": slug } }),
    ),

  saveProgress: (sessionId: string, scenarioSlug: string, snapshot: unknown) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError('saveProgress', err),
      try: async () => {
        const ref = scopedDb.scopedCollection('user_progress').doc(`${sessionId}_${scenarioSlug}`);
        await ref.set(
          {
            completed: false,
            completedAt: null,
            scenarioSlug,
            sessionId,
            snapshot,
            updatedAt: new Date(),
          },
          { merge: true },
        );
      },
    }).pipe(Effect.withSpan("db.scenarios.saveProgress", { attributes: { "db.scenarios.slug": scenarioSlug } })),
});

export const ScenarioQueriesLayer = Layer.effect(
  ScenarioQueries,
  Effect.gen(function* () {
    const scopedDb = yield* ScopedDb;
    return makeScenarioQueries(scopedDb);
  }),
);

export const ScenarioQueriesLive = ScenarioQueriesLayer.pipe(
  Layer.provide(ScopedDbLive),
  Layer.provide(FirestoreClientLive),
);
