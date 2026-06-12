import type { GymLeaderPart } from '@pokedojo/types';

import { assign, createMachine } from 'xstate';

export interface GymLeaderContext {
  correctCount: number;
  currentPartIndex: number;
  partResults: boolean[];
  parts: GymLeaderPart[];
  passed: boolean;
  passingScore: number;
  title: string;
}

export type GymLeaderEvent =
  | { correct: boolean; type: 'ANSWER_PART' }
  | { gymLeader: { parts: GymLeaderPart[]; passingScore: number; title: string }; type: 'START' };

export const gymLeaderMachine = createMachine({
  context: {
    correctCount: 0,
    currentPartIndex: 0,
    partResults: [],
    parts: [],
    passed: false,
    passingScore: 0.8,
    title: '',
  },
  id: 'gymLeader',
  initial: 'idle',
  states: {
    idle: {
      on: {
        START: {
          actions: assign(({ event }) => ({
            correctCount: 0,
            currentPartIndex: 0,
            partResults: [],
            parts: event.gymLeader.parts,
            passed: false,
            passingScore: event.gymLeader.passingScore,
            title: event.gymLeader.title,
          })),
          target: 'presenting',
        },
      },
    },
    presenting: {
      on: {
        ANSWER_PART: [
          {
            actions: assign(({ context, event }) => ({
              correctCount: event.correct ? context.correctCount + 1 : context.correctCount,
              currentPartIndex: context.currentPartIndex + 1,
              partResults: [...context.partResults, event.correct],
            })),
            guard: ({ context }) =>
              context.currentPartIndex < context.parts.length - 1,
            target: 'presenting',
          },
          {
            actions: assign(({ context, event }) => {
              const finalCorrect = event.correct ? context.correctCount + 1 : context.correctCount;
              const total = context.parts.length;
              const score = total > 0 ? finalCorrect / total : 0;
              return {
                correctCount: finalCorrect,
                partResults: [...context.partResults, event.correct],
                passed: score >= context.passingScore,
              };
            }),
            target: 'results',
          },
        ],
      },
    },
    results: {
      type: 'final',
    },
  },
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- XState v5 machine typing pattern
  types: {} as {
    context: GymLeaderContext;
    events: GymLeaderEvent;
  },
});
