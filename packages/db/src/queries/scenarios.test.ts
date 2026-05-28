import { Effect, Layer } from 'effect';
import { describe, expect, it } from 'vitest';

import { ScenarioNotFoundError, ScenarioQueries } from './scenarios.js';

const mockScenarioDoc = {
  _id: 'scn_mock',
  createdAt: new Date(),
  definition: { id: 'scenario', initial: 'idle', states: {} },
  gymSlug: 'card-chain',
  order: 1,
  slug: 'opening-hand-analysis',
  version: 1,
};

const TestQueriesLive = Layer.succeed(ScenarioQueries, {
  loadByGym: () => Effect.succeed([{ ...mockScenarioDoc, slug: 'opening-hand-analysis' }]),
  loadBySlug: (slug: string) =>
    slug === 'opening-hand-analysis'
      ? Effect.succeed(mockScenarioDoc)
      : Effect.fail(new ScenarioNotFoundError(slug)),
  loadProgress: () => Effect.succeed(null),
  loadRawBySlug: (slug: string) =>
    slug === 'opening-hand-analysis'
      ? Effect.succeed({ ...mockScenarioDoc })
      : Effect.fail(new ScenarioNotFoundError(slug)),
  saveProgress: () => Effect.succeed(undefined),
});

describe('ScenarioQueries', () => {
  it('returns scenario when found', async () => {
    const result = await ScenarioQueries.pipe(
      Effect.flatMap(q => q.loadBySlug('opening-hand-analysis')),
      Effect.provide(TestQueriesLive),
      Effect.runPromise
    );
    expect(result.gymSlug).toBe('card-chain');
  });

  it('fails with ScenarioNotFoundError when not found', async () => {
    const result = await ScenarioQueries.pipe(
      Effect.flatMap(q => q.loadBySlug('nonexistent')),
      Effect.provide(TestQueriesLive),
      Effect.runPromiseExit
    );
    expect(result._tag).toBe('Failure');
  });
});
