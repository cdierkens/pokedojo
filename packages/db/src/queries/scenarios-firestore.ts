import { Effect, Layer } from 'effect';
import {
  ScenarioNotFoundError,
  ScenarioQueries,
  classifyFirestoreError,
} from './scenarios.js';
import type { ScenarioDoc, UserProgressDoc } from '../scenarios.js';
import { ScopedDb, makeScopedDb } from '../scoped-db.js';
import fs from 'fs';

const envInfo = `GOOGLE_CLOUD_PROJECT=${process.env.GOOGLE_CLOUD_PROJECT ?? 'unset'}, FIRESTORE_DATABASE_ID=${process.env.FIRESTORE_DATABASE_ID ?? 'unset'}, GOOGLE_APPLICATION_CREDENTIALS=${process.env.GOOGLE_APPLICATION_CREDENTIALS ?? 'unset'}, POKEDOJO_ENV=${process.env.POKEDOJO_ENV ?? 'unset'}`;
fs.appendFileSync('/tmp/pokedojo-env-module.log', `[scenarios-firestore] Module loaded: ${envInfo}\n`);

const getDbContext = () => ({
  project: process.env.GOOGLE_CLOUD_PROJECT || "pokemon-496719",
  database: process.env.FIRESTORE_DATABASE_ID || "(default)",
  environment: process.env.POKEDOJO_ENV === 'prod' ? 'prod' : 'dev',
});

export const makeScenarioQueries = (scopedDb: ScopedDb): ScenarioQueries => ({
  loadBySlug: (slug: string) =>
    Effect.tryPromise({
      try: async () => scopedDb.scopedCollection('scenarios').doc(slug).get(),
      catch: (err) => classifyFirestoreError('loadBySlug', err),
    }).pipe(
      Effect.flatMap((doc) => {
        if (!doc.exists) {
          console.error(`[scenarios] loadBySlug("${slug}") not found in project=${getDbContext().project}, database=${getDbContext().database}, environment=${getDbContext().environment}`);
          return Effect.fail(new ScenarioNotFoundError(slug, getDbContext()));
        }
        return Effect.succeed(doc.data() as ScenarioDoc);
      }),
    ),

  loadByGym: (gymSlug: string) =>
    Effect.tryPromise({
      try: async () => {
        const snapshot = await scopedDb.scopedCollection('scenarios')
          .where('gymSlug', '==', gymSlug)
          .get();
        return snapshot.docs.map((doc) => ({
          slug: doc.id,
          ...doc.data(),
        })) as (ScenarioDoc & { slug: string })[];
      },
      catch: (err) => classifyFirestoreError('loadByGym', err),
    }).pipe(
      Effect.catchAll(() => Effect.succeed([] as (ScenarioDoc & { slug: string })[])),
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
