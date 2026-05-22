import type { BoardState, DecisionStep } from '@pokedojo/types';

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useScenarioPlayer } from './useScenarioPlayer.js';

const mockBoardState: BoardState = {
  active: 'swsh12-123',
  bench: [],
  deckCount: 50,
  discard: [],
  hand: ['swsh12-456'],
  prizes: 6,
};

const mockStep: DecisionStep = {
  boardState: mockBoardState,
  choices: [
    { choiceText: 'Option A', consequenceNarrative: 'Good', explanation: 'Test', id: 'a', isCorrect: true, nextStepId: null },
  ],
  contextNarrative: 'Test context',
  id: 'step-1',
  opponentBoard: mockBoardState,
  opponentHandCount: 3,
  question: 'What do you play?',
  stepNumber: 1,
};

const mockOnLoad = vi.fn().mockResolvedValue({ boardState: mockBoardState, opponentBoard: mockBoardState, opponentHandCount: 3, step: mockStep });
const mockOnSave = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useScenarioPlayer', () => {
  it('starts in loading state', () => {
    const { result } = renderHook(() =>
      useScenarioPlayer({ onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave, scenarioSlug: 'test' })
    );
    expect(result.current.state.matches('loading')).toBe(true);
  });

  it('loads scenario and transitions to presenting', async () => {
    const { result } = renderHook(() =>
      useScenarioPlayer({ onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave, scenarioSlug: 'test' })
    );

    await waitFor(() => {
      expect(result.current.state.matches('presenting')).toBe(true);
    });

    expect(result.current.state.context.currentStep).toEqual(mockStep);
  });

  it('selects a choice and transitions to choosing', async () => {
    const { result } = renderHook(() =>
      useScenarioPlayer({ onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave, scenarioSlug: 'test' })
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
      useScenarioPlayer({ onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave, scenarioSlug: 'test' })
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
    renderHook(() =>
      useScenarioPlayer({ onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave, scenarioSlug: 'test' })
    );

    await waitFor(() => {
      expect(mockOnSave).toHaveBeenCalled();
    });
  });

  it('inspects discard pile', () => {
    const { result } = renderHook(() =>
      useScenarioPlayer({ onLoadScenario: mockOnLoad, onSaveProgress: mockOnSave, scenarioSlug: 'test' })
    );

    act(() => {
      result.current.inspectDiscard('player', ['card-1', 'card-2']);
    });

    expect(result.current.discardViewer).toEqual({ cards: ['card-1', 'card-2'], owner: 'player' });
  });
});
