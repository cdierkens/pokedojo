import type { BoardState, DecisionChoice, DecisionStep } from '@pokedojo/types';

import { assign, createMachine } from 'xstate';

export interface ScenarioContext {
  boardState: BoardState | null;
  choicesHistory: { choiceId: string; stepId: string; }[];
  currentChoices: DecisionChoice[];
  currentStep: DecisionStep | null;
  error: null | string;
  opponentBoard: BoardState;
  opponentHandCount: number;
  scenarioSlug: string;
  selectedChoice: DecisionChoice | null;
}

export type ScenarioEvent =
  | { boardState: BoardState; opponentBoard: BoardState; opponentHandCount: number; step: DecisionStep; type: 'SCENARIO_LOADED'; }
  | { boardState: BoardState | null; opponentBoard: BoardState | null; opponentHandCount: null | number; step: DecisionStep | null; type: 'ADVANCE_STEP'; }
  | { choice: DecisionChoice; type: 'SELECT_CHOICE'; }
  | { error: string; type: 'SET_ERROR'; }
  | { scenarioSlug: string; type: 'LOAD_SCENARIO'; }
  | { type: 'PLAY_CONSEQUENCE' };

export const scenarioMachine = createMachine({
  context: {
    boardState: null,
    choicesHistory: [],
    currentChoices: [],
    currentStep: null,
    error: null,
    opponentBoard: { active: '', bench: [], deckCount: 60, discard: [], hand: [], prizes: 6 },
    opponentHandCount: 3,
    scenarioSlug: '',
    selectedChoice: null,
  },
  id: 'scenario',
  initial: 'idle',
  states: {
    choosing: {
      on: {
        PLAY_CONSEQUENCE: {
          target: 'consequence',
        },
      },
    },
    complete: {
      type: 'final',
    },
    consequence: {
      on: {
        ADVANCE_STEP: [
          {
            actions: assign({
              boardState: ({ event }) => event.boardState,
              choicesHistory: ({ context }) =>
                context.currentStep && context.selectedChoice
                  ? [...context.choicesHistory, { choiceId: context.selectedChoice.id, stepId: context.currentStep.id }]
                  : context.choicesHistory,
              currentChoices: ({ event }) => event.step ? [...event.step.choices] : [],
              currentStep: ({ event }) => event.step,
              opponentBoard: ({ context, event }) => event.opponentBoard ?? context.opponentBoard,
              opponentHandCount: ({ context, event }) => event.opponentHandCount ?? context.opponentHandCount,
              selectedChoice: null,
            }),
            guard: ({ event }) => event.step !== null,
            target: 'presenting',
          },
          {
            actions: assign({
              choicesHistory: ({ context }) =>
                context.currentStep && context.selectedChoice
                  ? [...context.choicesHistory, { choiceId: context.selectedChoice.id, stepId: context.currentStep.id }]
                  : context.choicesHistory,
              selectedChoice: null,
            }),
            target: 'complete',
          },
        ],
      },
    },
    error: {
      type: 'final',
    },
    idle: {
      on: {
        LOAD_SCENARIO: {
          actions: assign({ scenarioSlug: ({ event }) => event.scenarioSlug }),
          target: 'loading',
        },
      },
    },
    loading: {
      on: {
        SCENARIO_LOADED: {
          actions: assign({
            boardState: ({ event }) => event.boardState,
            currentChoices: ({ event }) => [...event.step.choices],
            currentStep: ({ event }) => event.step,
            opponentBoard: ({ event }) => event.opponentBoard,
            opponentHandCount: ({ event }) => event.opponentHandCount,
          }),
          target: 'presenting',
        },
        SET_ERROR: {
          actions: assign({ error: ({ event }) => event.error }),
          target: 'error',
        },
      },
    },
    presenting: {
      on: {
        SELECT_CHOICE: {
          actions: assign({ selectedChoice: ({ event }) => event.choice }),
          target: 'choosing',
        },
      },
    },
  },
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- XState v5 machine typing pattern
  types: {} as {
    context: ScenarioContext;
    events: ScenarioEvent;
  },
});
