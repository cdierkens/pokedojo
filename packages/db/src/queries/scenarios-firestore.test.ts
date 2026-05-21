import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Effect } from 'effect';
import { makeScenarioQueries } from './scenarios-firestore.js';
import type { ScenarioDoc } from '../scenarios.js';
import type { ScopedDb } from '../scoped-db.js';

const mockGet = vi.fn();
const mockSet = vi.fn();
const mockWhereGet = vi.fn();
const mockWhere = vi.fn().mockReturnValue({ get: mockWhereGet });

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
  gymSlug: 'card-chain',
  order: 1,
  definition: {
    id: 'opening-hand',
    gymSlug: 'card-chain',
    title: 'Opening Hand',
    description: 'Test scenario',
    steps: [
      {
        id: 'step-1',
        stepNumber: 1,
        boardState: { active: 'sv08-001', bench: [], hand: [], discard: [], prizes: 6, deckCount: 60 },
        question: 'Test?',
        contextNarrative: 'Test context',
        choices: [
          { id: 'a', choiceText: 'Option A', isCorrect: true, consequenceNarrative: 'Good', explanation: 'Test', nextStepId: null },
        ],
      },
    ],
  },
  version: 1,
  createdAt: new Date(),
};

describe('ScenarioQueries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads scenario by slug', async () => {
    mockGet.mockResolvedValue({
      exists: true,
      data: () => mockScenario,
      id: 'opening-hand',
    });

    const result = await Effect.runPromise(queries.loadBySlug('opening-hand'));
    expect(result.gymSlug).toBe('card-chain');
  });

  it('returns ScenarioNotFoundError when slug not found', async () => {
    mockGet.mockResolvedValue({ exists: false });

    const result = await Effect.runPromiseExit(queries.loadBySlug('missing'));
    expect(result._tag).toBe('Failure');
    if (result._tag === 'Failure' && result.cause._tag === 'Fail') {
      expect(result.cause.error._tag).toBe('ScenarioNotFoundError');
    }
  });

  it('loads scenarios by gym slug', async () => {
    mockWhereGet.mockResolvedValue({
      docs: [
        { id: 'scenario-1', data: () => ({ ...mockScenario, gymSlug: 'card-chain' }) },
        { id: 'scenario-2', data: () => ({ ...mockScenario, gymSlug: 'card-chain', order: 2 }) },
      ],
    });

    const result = await Effect.runPromise(queries.loadByGym('card-chain'));
    expect(result).toHaveLength(2);
    expect(result[0].slug).toBe('scenario-1');
  });

  it('saves progress with environment field', async () => {
    mockSet.mockResolvedValue(undefined);

    const result = await Effect.runPromiseExit(
      queries.saveProgress('session-1', 'opening-hand', { value: 'presenting' }),
    );

    expect(result._tag).toBe('Success');
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'session-1',
        scenarioSlug: 'opening-hand',
        environment: 'dev',
      }),
      { merge: true },
    );
  });

  it('loads progress', async () => {
    mockGet.mockResolvedValue({
      exists: true,
      data: () => ({
        sessionId: 'session-1',
        scenarioSlug: 'opening-hand',
        snapshot: { value: 'presenting' },
        completed: false,
        completedAt: null,
      }),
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
});
