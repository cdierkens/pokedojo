 
/* eslint-disable @typescript-eslint/consistent-type-assertions, @typescript-eslint/no-explicit-any -- Firestore SDK mocks require type assertions */
import { Effect } from 'effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ScenarioDoc } from '../schemas.js';
import type { ScopedDb } from '../scoped-db.js';

import { makeScenarioQueries } from './scenarios-firestore.js';

const mockGet = vi.fn();
const mockSet = vi.fn();
const mockWhereGet = vi.fn();
const mockChainable: any = {
  get: mockWhereGet,
  limit: vi.fn().mockReturnValue({ get: mockWhereGet }),
  orderBy: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
};
const mockWhere = vi.fn().mockReturnValue(mockChainable);

const mockScopedDb: ScopedDb = {
  db: {} as any,
  environment: 'dev',
  scopedCollection: () => ({
    doc: () => ({
      get: mockGet,
      set: mockSet,
    }),
    where: mockWhere,
  }) as any,
};

const queries = makeScenarioQueries(mockScopedDb);

const mockScenario: ScenarioDoc = {
  _id: 'opening-hand',
  description: 'Test scenario',
  gymSlug: 'card-chain',
  order: 1,
  slug: 'opening-hand',
  steps: [
    {
      boardState: { active: 'sv08-001', bench: [], deckCount: 60, discard: [], hand: [], prizes: 6 },
      choices: [
        { choiceText: 'Option A', consequenceNarrative: 'Good', explanation: 'Test', id: 'a', isCorrect: true, nextStepId: null },
      ],
      contextNarrative: 'Test context',
      id: 'step-1',
      question: 'Test?',
      stepNumber: 1,
    },
  ],
  title: 'Opening Hand',
  version: 1,
};

describe('ScenarioQueries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads scenario by slug', async () => {
    mockWhereGet.mockResolvedValue({
      docs: [
        { data: () => ({ ...mockScenario, _id: 'opening-hand', slug: 'opening-hand' }), id: 'opening-hand' },
      ],
      empty: false,
    });

    const result = await Effect.runPromise(queries.loadBySlug('opening-hand'));
    expect(result.gymSlug).toBe('card-chain');
    expect(result.slug).toBe('opening-hand');
  });

  it('returns ScenarioNotFoundError when slug not found', async () => {
    mockWhereGet.mockResolvedValue({ docs: [], empty: true });

    const result = await Effect.runPromiseExit(queries.loadBySlug('missing'));
    expect(result._tag).toBe('Failure');
    if (result._tag === 'Failure' && result.cause._tag === 'Fail') {
      expect(result.cause.error._tag).toBe('ScenarioNotFoundError');
    }
  });

  it('fails with a typed FirestoreDecodeError for a malformed scenario instead of throwing', async () => {
    mockWhereGet.mockResolvedValue({
      docs: [{ data: () => ({ slug: 'opening-hand' }), id: 'opening-hand' }],
      empty: false,
    });

    const exit = await Effect.runPromiseExit(queries.loadBySlug('opening-hand'));
    expect(exit._tag).toBe('Failure');
    if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
    expect(exit.cause.error).toMatchObject({ _tag: 'FirestoreDecodeError', docId: 'opening-hand' });
  });

  it('loads scenarios by gym slug', async () => {
    mockWhereGet.mockResolvedValue({
      docs: [
        { data: () => ({ ...mockScenario, gymSlug: 'card-chain', slug: 'scenario-1' }), id: 'scenario-1' },
        { data: () => ({ ...mockScenario, gymSlug: 'card-chain', order: 2, slug: 'scenario-2' }), id: 'scenario-2' },
      ],
    });

    const result = await Effect.runPromise(queries.loadByGym('card-chain'));
    expect(result).toHaveLength(2);
    expect(result[0].slug).toBe('scenario-1');
  });

  it('loads scenarios by gym slug, dropping an undecodable one instead of throwing', async () => {
    mockWhereGet.mockResolvedValue({
      docs: [
        { data: () => ({ ...mockScenario, gymSlug: 'card-chain', slug: 'scenario-1' }), id: 'scenario-1' },
        { data: () => ({ gymSlug: 'card-chain' }), id: 'broken' },
      ],
    });

    const result = await Effect.runPromise(queries.loadByGym('card-chain'));
    expect(result.map((s) => s.slug)).toEqual(['scenario-1']);
  });

  it('saves progress', async () => {
    mockSet.mockResolvedValue(undefined);

    const result = await Effect.runPromiseExit(
      queries.saveProgress('session-1', 'opening-hand', { value: 'presenting' }),
    );

    expect(result._tag).toBe('Success');
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        scenarioSlug: 'opening-hand',
        sessionId: 'session-1',
      }),
      { merge: true },
    );
  });

  it('loads progress', async () => {
    mockGet.mockResolvedValue({
      data: () => ({
        completed: false,
        completedAt: null,
        scenarioSlug: 'opening-hand',
        sessionId: 'session-1',
        snapshot: { value: 'presenting' },
      }),
      exists: true,
    });

    const result = await Effect.runPromise(queries.loadProgress('session-1', 'opening-hand'));
    expect(result).not.toBeNull();
    expect(result?.sessionId).toBe('session-1');
  });

  it('returns null when progress not found', async () => {
    mockGet.mockResolvedValue({ exists: false });

    const result = await Effect.runPromise(queries.loadProgress('session-1', 'opening-hand'));
    expect(result).toBeNull();
  });

  it('drops an undecodable progress document, returning null instead of throwing', async () => {
    mockGet.mockResolvedValue({
      data: () => ({ completed: 'not-a-boolean', scenarioSlug: 'opening-hand', sessionId: 'session-1' }),
      exists: true,
    });

    const result = await Effect.runPromise(queries.loadProgress('session-1', 'opening-hand'));
    expect(result).toBeNull();
  });
});
