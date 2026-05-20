import { describe, it, expect } from 'vitest';
import { createActor } from 'xstate';
import { scenarioMachine } from './scenario-machine.js';
import type { BoardState, DecisionStep } from '@pokedojo/types';

const mockBoardState: BoardState = {
  active: 'swsh12-123',
  bench: [],
  hand: ['swsh12-456', 'swsh12-789'],
  discard: [],
  prizes: 6,
  deckCount: 50,
};

const mockOpponentBoard: BoardState = {
  active: 'swsh12-100',
  bench: ['swsh12-200'],
  hand: [],
  discard: [],
  prizes: 6,
  deckCount: 55,
};

const mockStep: DecisionStep = {
  id: 'step-1',
  stepNumber: 1,
  boardState: mockBoardState,
  opponentBoard: mockOpponentBoard,
  opponentHandCount: 6,
  question: 'What do you play first?',
  contextNarrative: 'You open with Ultra Ball...',
  choices: [
    { id: 'a', choiceText: 'Ultra Ball', isCorrect: true, consequenceNarrative: 'Good choice', explanation: 'Search first', nextStepId: 'step-2' },
    { id: 'b', choiceText: 'Play Basic', isCorrect: false, consequenceNarrative: 'Slow start', explanation: 'Too slow', nextStepId: null },
  ],
};

describe('scenarioMachine', () => {
  it('starts in idle state', () => {
    const actor = createActor(scenarioMachine).start();
    expect(actor.getSnapshot().value).toBe('idle');
    actor.stop();
  });

  it('transitions idle -> loading on LOAD_SCENARIO', () => {
    const actor = createActor(scenarioMachine).start();
    actor.send({ type: 'LOAD_SCENARIO', scenarioSlug: 'test' });
    expect(actor.getSnapshot().value).toBe('loading');
    expect(actor.getSnapshot().context.scenarioSlug).toBe('test');
    actor.stop();
  });

  it('transitions loading -> presenting on SCENARIO_LOADED', () => {
    const actor = createActor(scenarioMachine).start();
    actor.send({ type: 'LOAD_SCENARIO', scenarioSlug: 'test' });
    actor.send({ type: 'SCENARIO_LOADED', step: mockStep, boardState: mockBoardState, opponentBoard: mockOpponentBoard, opponentHandCount: 6 });
    expect(actor.getSnapshot().value).toBe('presenting');
    expect(actor.getSnapshot().context.currentStep).toEqual(mockStep);
    actor.stop();
  });

  it('transitions presenting -> choosing -> consequence -> complete', () => {
    const actor = createActor(scenarioMachine).start();
    actor.send({ type: 'LOAD_SCENARIO', scenarioSlug: 'test' });
    actor.send({ type: 'SCENARIO_LOADED', step: mockStep, boardState: mockBoardState, opponentBoard: mockOpponentBoard, opponentHandCount: 6 });
    actor.send({ type: 'SELECT_CHOICE', choice: mockStep.choices[0] });
    expect(actor.getSnapshot().value).toBe('choosing');
    actor.send({ type: 'PLAY_CONSEQUENCE' });
    expect(actor.getSnapshot().value).toBe('consequence');
    actor.send({ type: 'ADVANCE_STEP', step: null, boardState: null, opponentBoard: null, opponentHandCount: null });
    expect(actor.getSnapshot().value).toBe('complete');
    actor.stop();
  });

  it('transitions to presenting when next step exists', () => {
    const actor = createActor(scenarioMachine).start();
    actor.send({ type: 'LOAD_SCENARIO', scenarioSlug: 'test' });
    actor.send({ type: 'SCENARIO_LOADED', step: mockStep, boardState: mockBoardState, opponentBoard: mockOpponentBoard, opponentHandCount: 6 });
    actor.send({ type: 'SELECT_CHOICE', choice: mockStep.choices[0] });
    actor.send({ type: 'PLAY_CONSEQUENCE' });
    actor.send({ type: 'ADVANCE_STEP', step: mockStep, boardState: mockBoardState, opponentBoard: mockOpponentBoard, opponentHandCount: 5 });
    expect(actor.getSnapshot().value).toBe('presenting');
    expect(actor.getSnapshot().context.choicesHistory).toHaveLength(1);
    actor.stop();
  });
});
