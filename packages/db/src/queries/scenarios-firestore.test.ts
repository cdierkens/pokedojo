import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Effect } from 'effect';
import {
  makeScenarioQueries,
  ScenarioQueriesLive,
} from './scenarios-firestore.js';
import { ScenarioNotFoundError } from './scenarios.js';
import type { ScenarioDoc } from '../scenarios.js';

// Mock Firestore module
const mockGet = vi.fn();
const mockSet = vi.fn();
const mockWhere = vi.fn();

vi.mock('@google-cloud/firestore', async () => {
  const actual = await vi.importActual('@google-cloud/firestore');
  function MockFirestore() {
    return {
      collection: () => ({
        doc: () => ({
          get: mockGet,
          set: mockSet,
        }),
        where: () => ({
          get: mockWhere,
        }),
      }),
    };
  }
  return {
    ...actual,
    Firestore: MockFirestore,
  };
});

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

describe('ScenarioQueriesLive', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads scenario by slug', async () => {
    mockGet.mockResolvedValue({
      exists: true,
      data: () => mockScenario,
      id: 'opening-hand',
    });

    const program = makeScenarioQueries().loadBySlug('opening-hand');
    const result = await Effect.runPromise(Effect.provide(program, ScenarioQueriesLive));

    expect(result.gymSlug).toBe('card-chain');
  });

  it('returns ScenarioNotFoundError when slug not found', async () => {
    mockGet.mockResolvedValue({ exists: false });

    const program = makeScenarioQueries().loadBySlug('missing');
    const result = await Effect.runPromiseExit(Effect.provide(program, ScenarioQueriesLive));

    expect(result._tag).toBe('Failure');
    if (result._tag === 'Failure' && result.cause._tag === 'Fail') {
      expect(result.cause.error._tag).toBe('ScenarioNotFoundError');
    }
  });

  it('loads scenarios by gym slug', async () => {
    mockWhere.mockResolvedValue({
      docs: [
        { id: 'scenario-1', data: () => ({ ...mockScenario, gymSlug: 'card-chain' }) },
        { id: 'scenario-2', data: () => ({ ...mockScenario, gymSlug: 'card-chain', order: 2 }) },
      ],
    });

    const program = makeScenarioQueries().loadByGym('card-chain');
    const result = await Effect.runPromise(Effect.provide(program, ScenarioQueriesLive));

    expect(result).toHaveLength(2);
    expect(result[0].slug).toBe('scenario-1');
  });

  it('saves progress', async () => {
    mockSet.mockResolvedValue(undefined);

    const program = makeScenarioQueries().saveProgress(
      'session-1',
      'opening-hand',
      { value: 'presenting', context: {} },
    );
    const result = await Effect.runPromiseExit(Effect.provide(program, ScenarioQueriesLive));

    expect(result._tag).toBe('Success');
    expect(mockSet).toHaveBeenCalled();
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

    const program = makeScenarioQueries().loadProgress('session-1', 'opening-hand');
    const result = await Effect.runPromise(Effect.provide(program, ScenarioQueriesLive));

    expect(result).not.toBeNull();
    expect(result?.sessionId).toBe('session-1');
  });

  it('returns null when progress not found', async () => {
    mockGet.mockResolvedValue({ exists: false });

    const program = makeScenarioQueries().loadProgress('session-1', 'opening-hand');
    const result = await Effect.runPromise(Effect.provide(program, ScenarioQueriesLive));

    expect(result).toBeNull();
  });
});
