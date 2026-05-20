import { createMachine, assign } from 'xstate';
import type { BoardState, DecisionStep, DecisionChoice } from '@pokedojo/types';

export interface ScenarioContext {
  scenarioSlug: string;
  currentStep: DecisionStep | null;
  currentChoices: DecisionChoice[];
  selectedChoice: DecisionChoice | null;
  choicesHistory: { stepId: string; choiceId: string }[];
  boardState: BoardState | null;
  error: string | null;
}

export type ScenarioEvent =
  | { type: 'LOAD_SCENARIO'; scenarioSlug: string }
  | { type: 'SCENARIO_LOADED'; step: DecisionStep; boardState: BoardState }
  | { type: 'SELECT_CHOICE'; choice: DecisionChoice }
  | { type: 'PLAY_CONSEQUENCE' }
  | { type: 'ADVANCE_STEP'; step: DecisionStep | null; boardState: BoardState | null }
  | { type: 'SET_ERROR'; error: string };

export const scenarioMachine = createMachine({
  id: 'scenario',
  types: {} as {
    context: ScenarioContext;
    events: ScenarioEvent;
  },
  initial: 'idle',
  context: {
    scenarioSlug: '',
    currentStep: null,
    currentChoices: [],
    selectedChoice: null,
    choicesHistory: [],
    boardState: null,
    error: null,
  },
  states: {
    idle: {
      on: {
        LOAD_SCENARIO: {
          target: 'loading',
          actions: assign({ scenarioSlug: ({ event }) => event.scenarioSlug }),
        },
      },
    },
    loading: {
      on: {
        SCENARIO_LOADED: {
          target: 'presenting',
          actions: assign({
            currentStep: ({ event }) => event.step,
            currentChoices: ({ event }) => [...event.step.choices] as DecisionChoice[],
            boardState: ({ event }) => event.boardState,
          }),
        },
        SET_ERROR: {
          target: 'error',
          actions: assign({ error: ({ event }) => event.error }),
        },
      },
    },
    presenting: {
      on: {
        SELECT_CHOICE: {
          target: 'choosing',
          actions: assign({ selectedChoice: ({ event }) => event.choice }),
        },
      },
    },
    choosing: {
      on: {
        PLAY_CONSEQUENCE: {
          target: 'consequence',
        },
      },
    },
    consequence: {
      on: {
        ADVANCE_STEP: [
          {
            guard: ({ event }) => event.step !== null,
            target: 'presenting',
            actions: assign({
              currentStep: ({ event }) => event.step,
              currentChoices: ({ event }) => event.step ? [...event.step.choices] as DecisionChoice[] : [],
              boardState: ({ event }) => event.boardState,
              selectedChoice: null,
              choicesHistory: ({ context }) =>
                context.currentStep && context.selectedChoice
                  ? [...context.choicesHistory, { stepId: context.currentStep.id, choiceId: context.selectedChoice.id }]
                  : context.choicesHistory,
            }),
          },
          {
            target: 'complete',
            actions: assign({
              selectedChoice: null,
              choicesHistory: ({ context }) =>
                context.currentStep && context.selectedChoice
                  ? [...context.choicesHistory, { stepId: context.currentStep.id, choiceId: context.selectedChoice.id }]
                  : context.choicesHistory,
            }),
          },
        ],
      },
    },
    complete: {
      type: 'final',
    },
    error: {
      type: 'final',
    },
  },
});
