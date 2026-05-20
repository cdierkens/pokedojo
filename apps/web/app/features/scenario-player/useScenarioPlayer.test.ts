import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useScenarioPlayer } from './useScenarioPlayer.js';
import type { BoardState, DecisionStep } from '@pokedojo/types';

const mockBoardState: BoardState = {
  active: 'swsh12-123',
  bench: [],
  hand: ['swsh12-456'],
  discard: [],
  prizes: 6,
  deckCount: 50,
};

const mockStep: DecisionStep = {
  id: 'step-1',
  stepNumber: 1,
  boardState: mockBoardState,
  opponentBoard: mockBoardState,
  opponentHandCount: 3,
  question: 'What do you play?',
  contextNarrative: 'Test context',
  choices: [
    { id: 'a', choiceText: 'Option A', isCorrect: true, consequenceNarrative: 'Good', explanation: 'Test', nextStepId: null },
  ],
};

const mockOnLoad = vi.fn().mockResolvedValue({ step: mockStep, boardState: mockBoardState, opponentBoard: mockBoardState, opponentHandCount: 3 });
const mockOnSave = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useScenarioPlayer', () => {
  it('starts in loading state', () => {
    const { result } = renderHook(() =>
      useScenarioPlayer({ scenarioSlug: 'test', onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave })
    );
    expect(result.current.state.matches('loading')).toBe(true);
  });

  it('loads scenario and transitions to presenting', async () => {
    const { result } = renderHook(() =>
      useScenarioPlayer({ scenarioSlug: 'test', onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave })
    );

    await waitFor(() => {
      expect(result.current.state.matches('presenting')).toBe(true);
    });

    expect(result.current.state.context.currentStep).toEqual(mockStep);
  });

  it('selects a choice and transitions to choosing', async () => {
    const { result } = renderHook(() =>
      useScenarioPlayer({ scenarioSlug: 'test', onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave })
    );

    await waitFor(() => {
      expect(result.current.state.matches('presenting')).toBe(true);
    });

    act(() => {
      result.current.selectChoice(mockStep.choices[0]);
    });

    expect(result.current.state.matches('choosing')).toBe(true);
    expect(result.current.state.context.selectedChoice).toEqual(mockStep.choices[0]);
  });

  it('advances to complete when no next step', async () => {
    const { result } = renderHook(() =>
      useScenarioPlayer({ scenarioSlug: 'test', onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave })
    );

    await waitFor(() => {
      expect(result.current.state.matches('presenting')).toBe(true);
    });

    act(() => {
      result.current.selectChoice(mockStep.choices[0]);
      result.current.playConsequence();
      result.current.advance();
    });

    expect(result.current.state.matches('complete')).toBe(true);
  });

  it('calls onSaveProgress on state changes', async () => {
    const { result } = renderHook(() =>
      useScenarioPlayer({ scenarioSlug: 'test', onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave })
    );

    await waitFor(() => {
      expect(mockOnSave).toHaveBeenCalled();
    });
  });

  it('inspects discard pile', () => {
    const { result } = renderHook(() =>
      useScenarioPlayer({ scenarioSlug: 'test', onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave })
    );

    act(() => {
      result.current.inspectDiscard('player', ['card-1', 'card-2']);
    });

    expect(result.current.discardViewer).toEqual({ owner: 'player', cards: ['card-1', 'card-2'] });
  });
});
