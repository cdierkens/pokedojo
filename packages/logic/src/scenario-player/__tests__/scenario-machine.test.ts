import type { BoardState, DecisionStep } from '@pokedojo/types';

import { describe, expect, it } from 'vitest';
import { createActor } from 'xstate';

import { scenarioMachine } from '../scenario-machine.js';

const mockBoardState: BoardState = {
  active: 'swsh12-123',
  bench: [],
  deckCount: 50,
  discard: [],
  hand: ['swsh12-456', 'swsh12-789'],
  prizes: 6,
};

const mockOpponentBoard: BoardState = {
  active: 'swsh12-100',
  bench: ['swsh12-200'],
  deckCount: 55,
  discard: [],
  hand: [],
  prizes: 6,
};

const mockStep: DecisionStep = {
  boardState: mockBoardState,
  choices: [
    { choiceText: 'Ultra Ball', consequenceNarrative: 'Good choice', explanation: 'Search first', id: 'a', isCorrect: true, nextStepId: 'step-2' },
    { choiceText: 'Play Basic', consequenceNarrative: 'Slow start', explanation: 'Too slow', id: 'b', isCorrect: false, nextStepId: null },
  ],
  contextNarrative: 'You open with Ultra Ball...',
  id: 'step-1',
  opponentBoard: mockOpponentBoard,
  opponentHandCount: 6,
  question: 'What do you play first?',
  stepNumber: 1,
};

describe('scenarioMachine', () => {
  it('starts in idle state', () => {
    const actor = createActor(scenarioMachine).start();
    expect(actor.getSnapshot().value).toBe('idle');
    actor.stop();
  });

  it('transitions idle -> loading on LOAD_SCENARIO', () => {
    const actor = createActor(scenarioMachine).start();
    actor.send({ scenarioSlug: 'test', type: 'LOAD_SCENARIO' });
    expect(actor.getSnapshot().value).toBe('loading');
    expect(actor.getSnapshot().context.scenarioSlug).toBe('test');
    actor.stop();
  });

  it('transitions loading -> presenting on SCENARIO_LOADED', () => {
    const actor = createActor(scenarioMachine).start();
    actor.send({ scenarioSlug: 'test', type: 'LOAD_SCENARIO' });
    actor.send({ boardState: mockBoardState, opponentBoard: mockOpponentBoard, opponentHandCount: 6, step: mockStep, type: 'SCENARIO_LOADED' });
    expect(actor.getSnapshot().value).toBe('presenting');
    expect(actor.getSnapshot().context.currentStep).toEqual(mockStep);
    actor.stop();
  });

  it('transitions presenting -> choosing -> consequence -> complete', () => {
    const actor = createActor(scenarioMachine).start();
    actor.send({ scenarioSlug: 'test', type: 'LOAD_SCENARIO' });
    actor.send({ boardState: mockBoardState, opponentBoard: mockOpponentBoard, opponentHandCount: 6, step: mockStep, type: 'SCENARIO_LOADED' });
    actor.send({ choice: mockStep.choices[0], type: 'SELECT_CHOICE' });
    expect(actor.getSnapshot().value).toBe('choosing');
    actor.send({ type: 'PLAY_CONSEQUENCE' });
    expect(actor.getSnapshot().value).toBe('consequence');
    actor.send({ boardState: null, opponentBoard: null, opponentHandCount: null, step: null, type: 'ADVANCE_STEP' });
    expect(actor.getSnapshot().value).toBe('complete');
    actor.stop();
  });

  it('transitions to presenting when next step exists', () => {
    const actor = createActor(scenarioMachine).start();
    actor.send({ scenarioSlug: 'test', type: 'LOAD_SCENARIO' });
    actor.send({ boardState: mockBoardState, opponentBoard: mockOpponentBoard, opponentHandCount: 6, step: mockStep, type: 'SCENARIO_LOADED' });
    actor.send({ choice: mockStep.choices[0], type: 'SELECT_CHOICE' });
    actor.send({ type: 'PLAY_CONSEQUENCE' });
    actor.send({ boardState: mockBoardState, opponentBoard: mockOpponentBoard, opponentHandCount: 5, step: mockStep, type: 'ADVANCE_STEP' });
    expect(actor.getSnapshot().value).toBe('presenting');
    expect(actor.getSnapshot().context.choicesHistory).toHaveLength(1);
    actor.stop();
  });
});
