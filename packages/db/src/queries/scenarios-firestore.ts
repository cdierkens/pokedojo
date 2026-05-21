import { Effect, Layer } from 'effect';
import {
  ScenarioNotFoundError,
  ScenarioQueries,
  classifyFirestoreError,
} from './scenarios.js';
import type { ScenarioDoc, UserProgressDoc } from '../scenarios.js';
import { ScopedDb, makeScopedDb } from '../scoped-db.js';

const getDbContext = () => ({
  project: process.env.GOOGLE_CLOUD_PROJECT || "pokemon-496719",
  database: process.env.FIRESTORE_DATABASE_ID || "(default)",
  environment: process.env.POKEDOJO_ENV === 'prod' ? 'prod' : 'dev',
});

export const makeScenarioQueries = (scopedDb: ScopedDb): ScenarioQueries => ({
  loadBySlug: (slug: string) =>
    Effect.tryPromise({
      try: async () => {
        const snapshot = await scopedDb.scopedCollection('scenarios')
          .where('slug', '==', slug)
          .limit(1)
          .get();
        if (snapshot.empty) {
          return { exists: false as const };
        }
        return { exists: true as const, doc: snapshot.docs[0] };
      },
      catch: (err) => classifyFirestoreError('loadBySlug', err),
    }).pipe(
      Effect.flatMap((result) => {
        if (!result.exists) {
          console.error(`[scenarios] loadBySlug("${slug}") not found in project=${getDbContext().project}, database=${getDbContext().database}, environment=${getDbContext().environment}`);
          return Effect.fail(new ScenarioNotFoundError(slug, getDbContext()));
        }
        return Effect.succeed({ ...result.doc.data(), _id: result.doc.id } as ScenarioDoc);
      }),
    ),

  loadByGym: (gymSlug: string) =>
    Effect.tryPromise({
      try: async () => {
        const snapshot = await scopedDb.scopedCollection('scenarios')
          .where('gymSlug', '==', gymSlug)
          .get();
        return snapshot.docs.map((doc) => ({
          ...doc.data(),
          _id: doc.id,
        })) as ScenarioDoc[];
      },
      catch: (err) => classifyFirestoreError('loadByGym', err),
    }).pipe(
      Effect.catchAll(() => Effect.succeed([] as ScenarioDoc[])),
    ),

  saveProgress: (sessionId: string, scenarioSlug: string, snapshot: unknown) =>
    Effect.tryPromise({
      try: async () => {
        const ref = scopedDb.scopedCollection('user_progress').doc(`${sessionId}_${scenarioSlug}`);
        await ref.set(
          {
            sessionId,
            scenarioSlug,
            snapshot,
            completed: false,
            completedAt: null,
            updatedAt: new Date(),
          },
          { merge: true },
        );
      },
      catch: (err) => classifyFirestoreError('saveProgress', err),
    }).pipe(
      Effect.catchAll(() => Effect.succeed(undefined)),
    ),

  loadProgress: (sessionId: string, scenarioSlug: string) =>
    Effect.tryPromise({
      try: async () => {
        const doc = await scopedDb.scopedCollection('user_progress').doc(`${sessionId}_${scenarioSlug}`).get();
        if (!doc.exists) return null;
        return doc.data() as UserProgressDoc;
      },
      catch: (err) => classifyFirestoreError('loadProgress', err),
    }).pipe(
      Effect.catchAll(() => Effect.succeed(null as UserProgressDoc | null)),
    ),
});

export const ScenarioQueriesLive = Layer.effect(
  ScenarioQueries,
  Effect.sync(() => makeScenarioQueries(makeScopedDb())),
);
