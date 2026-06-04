import type {
  ActionEvent,
  ActionStep,
  ProReplayScenario,
  ReplayBoardState,
} from "@pokedojo/types";

import { assign, createMachine } from "xstate";

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

export interface ProReplayContext {
  currentActionIndex: number;
  opponentBoard: null | ReplayBoardState;
  opponentHandCount: number;
  playerBoard: null | ReplayBoardState;
  scenario: null | ProReplayScenario;
  score: { correct: number; incorrect: number };
  visibleActions: ActionStep[];
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export type ProReplayEvent =
  | { action: ActionEvent; type: "PLAYER_ACTION" }
  | { scenario: ProReplayScenario; type: "LOAD_SCENARIO" }
  | { type: "DISMISS_EXPLANATION" };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function actionsMatch(a: ActionEvent, b: ActionEvent): boolean {
  // For card-based actions, matching on cardId is sufficient for the decision trainer.
  // The player picks the right card — the action type (PLAY_ITEM vs PLAY_SUPPORTER) is implied.
  if (a.cardId && b.cardId) {
    return a.cardId === b.cardId;
  }
  // For non-card actions (PASS, ATTACK, RETREAT, USE_ABILITY), match on type
  return a.type === b.type;
}

// ---------------------------------------------------------------------------
// Machine
// ---------------------------------------------------------------------------

export const proReplayMachine = createMachine({
  context: {
    currentActionIndex: 0,
    opponentBoard: null,
    opponentHandCount: 0,
    playerBoard: null,
    scenario: null,
    score: { correct: 0, incorrect: 0 },
    visibleActions: [],
  },
  id: "proReplay",
  initial: "idle",
  states: {
    complete: {
      type: "final",
    },
    consequence: {
      on: {
        DISMISS_EXPLANATION: {
          target: "presenting",
        },
      },
    },
    correct: {
      on: {
        DISMISS_EXPLANATION: [
          {
            actions: assign({
              currentActionIndex: ({ context }) => context.currentActionIndex + 1,
              playerBoard: ({ context }) =>
                context.visibleActions[context.currentActionIndex]?.boardAfter ?? context.playerBoard,
            }),
            guard: ({ context }) =>
              context.currentActionIndex < context.visibleActions.length - 1,
            target: "presenting",
          },
          {
            actions: assign({
              currentActionIndex: ({ context }) => context.currentActionIndex + 1,
              playerBoard: ({ context }) =>
                context.visibleActions[context.currentActionIndex]?.boardAfter ?? context.playerBoard,
            }),
            target: "complete",
          },
        ],
      },
    },
    idle: {
      on: {
        LOAD_SCENARIO: {
          actions: assign({
            currentActionIndex: 0,
            opponentBoard: ({ event }) => event.scenario.initialBoard.opponent,
            opponentHandCount: ({ event }) => event.scenario.initialBoard.opponentHandCount,
            playerBoard: ({ event }) => event.scenario.initialBoard.player,
            scenario: ({ event }) => event.scenario,
            score: { correct: 0, incorrect: 0 },
            visibleActions: ({ event }) => [...event.scenario.actions],
          }),
          target: "presenting",
        },
      },
    },
    presenting: {
      on: {
        PLAYER_ACTION: [
          {
            // Correct action → show positive feedback
            actions: assign({
              score: ({ context }) => ({
                ...context.score,
                correct: context.score.correct + 1,
              }),
            }),
            guard: ({ context, event }) => {
              const step = context.visibleActions[context.currentActionIndex];
              return (
                step !== undefined &&
                actionsMatch(event.action, step.correctAction)
              );
            },
            target: "correct",
          },
          {
            // Incorrect action → consequence
            actions: assign({
              score: ({ context }) => ({
                ...context.score,
                incorrect: context.score.incorrect + 1,
              }),
            }),
            target: "consequence",
          },
        ],
      },
    },
  },
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- XState v5 machine typing pattern
  types: {} as {
    context: ProReplayContext;
    events: ProReplayEvent;
  },
});
