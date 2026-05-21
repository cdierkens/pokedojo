import { Effect, Layer } from 'effect';
import { ScenarioNotFoundError, ScenarioQueries } from './scenarios.js';
import type { ScenarioDoc, UserProgressDoc } from '../scenarios.js';
import { ScopedDb, ScopedDbLive } from '../scoped-db.js';

export const makeScenarioQueries = (scopedDb: ScopedDb): ScenarioQueries => ({
  loadBySlug: (slug: string) =>
    Effect.tryPromise({
      try: async () => scopedDb.scopedCollection('scenarios').doc(slug).get(),
      catch: (_error) => new ScenarioNotFoundError(slug),
    }).pipe(
      Effect.flatMap((doc) => {
        if (!doc.exists) {
          return Effect.fail(new ScenarioNotFoundError(slug));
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
      catch: () => new ScenarioNotFoundError(gymSlug),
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
            environment: scopedDb.environment,
          },
          { merge: true },
        );
      },
      catch: () => new Error('Failed to save progress'),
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
      catch: () => new Error('Failed to load progress'),
    }).pipe(
      Effect.catchAll(() => Effect.succeed(null as UserProgressDoc | null)),
    ),
});

const ScenarioQueriesRaw = Layer.effect(
  ScenarioQueries,
  Effect.map(ScopedDb, makeScenarioQueries),
);

export const ScenarioQueriesLive = Layer.merge(ScenarioQueriesRaw, ScopedDbLive);
