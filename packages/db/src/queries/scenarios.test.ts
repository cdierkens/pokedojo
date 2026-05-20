import { describe, it, expect } from 'vitest';
import { Effect, Layer } from 'effect';
import { ScenarioNotFoundError, ScenarioQueries } from './scenarios.js';

const mockScenario = {
  slug: 'opening-hand-analysis',
  gymSlug: 'card-chain',
  order: 1,
  definition: { id: 'scenario', initial: 'idle', states: {} },
  version: 1,
  createdAt: new Date(),
};

const TestQueriesLive = Layer.succeed(ScenarioQueries, {
  loadBySlug: (slug: string) =>
    slug === mockScenario.slug
      ? Effect.succeed(mockScenario)
      : Effect.fail(new ScenarioNotFoundError(slug)),
  loadByGym: () => Effect.succeed([mockScenario]),
  saveProgress: () => Effect.succeed(undefined),
  loadProgress: () => Effect.succeed(null),
});

describe('ScenarioQueries', () => {
  it('returns scenario when found', async () => {
    const result = await ScenarioQueries.pipe(
      Effect.flatMap(q => q.loadBySlug('opening-hand-analysis')),
      Effect.provide(TestQueriesLive),
      Effect.runPromise
    );
    expect(result.slug).toBe('opening-hand-analysis');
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
