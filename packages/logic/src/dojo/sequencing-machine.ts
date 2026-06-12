import type { SequencingQuestion } from '@pokedojo/types';

import { assign, createMachine } from 'xstate';

export interface SequencingContext {
  correctCount: number;
  currentQuestionIndex: number;
  graduated: boolean;
  lastAnswerCorrect: boolean | null;
  passingScore: number;
  questions: SequencingQuestion[];
  score: number;
  selectedOrder: string[];
  totalCount: number;
}

export type SequencingEvent =
  | { actionId: string; type: 'PLACE_ACTION' }
  | { actionId: string; type: 'REMOVE_ACTION' }
  | { passingScore: number; questionPool: SequencingQuestion[]; questionsPerAttempt: number; type: 'START' }
  | { type: 'CONTINUE' }
  | { type: 'SUBMIT' };

function checkOrder(question: SequencingQuestion, selectedOrder: string[]): boolean {
  const correctOrder = [...question.actions]
    .sort((a, b) => a.correctPosition - b.correctPosition)
    .map((a) => a.id);
  return (
    correctOrder.length === selectedOrder.length &&
    correctOrder.every((id, i) => id === selectedOrder[i])
  );
}

function drawQuestions(pool: SequencingQuestion[], count: number): SequencingQuestion[] {
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.min(count, pool.length));
}

export const sequencingMachine = createMachine({
  context: {
    correctCount: 0,
    currentQuestionIndex: 0,
    graduated: false,
    lastAnswerCorrect: null,
    passingScore: 0.8,
    questions: [],
    score: 0,
    selectedOrder: [],
    totalCount: 0,
  },
  id: 'sequencing',
  initial: 'idle',
  states: {
    complete: {
      type: 'final',
    },
    feedback: {
      on: {
        CONTINUE: [
          {
            actions: assign({
              currentQuestionIndex: ({ context }) => context.currentQuestionIndex + 1,
              selectedOrder: [],
            }),
            guard: ({ context }) =>
              context.currentQuestionIndex < context.questions.length - 1,
            target: 'presenting',
          },
          {
            actions: assign(({ context }) => {
              const total = context.questions.length;
              const correct = context.correctCount;
              const finalScore = total > 0 ? correct / total : 0;
              return {
                graduated: finalScore >= context.passingScore,
                score: finalScore,
                totalCount: total,
              };
            }),
            target: 'complete',
          },
        ],
      },
    },
    idle: {
      on: {
        START: {
          actions: assign(({ event }) => ({
            correctCount: 0,
            currentQuestionIndex: 0,
            graduated: false,
            lastAnswerCorrect: null,
            passingScore: event.passingScore,
            questions: drawQuestions(event.questionPool, event.questionsPerAttempt),
            score: 0,
            selectedOrder: [],
            totalCount: 0,
          })),
          target: 'presenting',
        },
      },
    },
    presenting: {
      on: {
        PLACE_ACTION: {
          actions: assign(({ context, event }) => ({
            selectedOrder: context.selectedOrder.includes(event.actionId)
              ? context.selectedOrder
              : [...context.selectedOrder, event.actionId],
          })),
        },
        REMOVE_ACTION: {
          actions: assign(({ context, event }) => ({
            selectedOrder: context.selectedOrder.filter((id) => id !== event.actionId),
          })),
        },
        SUBMIT: {
          actions: assign(({ context }) => {
            const question = context.questions[context.currentQuestionIndex];
            const isCorrect = checkOrder(question, context.selectedOrder);
            return {
              correctCount: isCorrect ? context.correctCount + 1 : context.correctCount,
              lastAnswerCorrect: isCorrect,
            };
          }),
          target: 'feedback',
        },
      },
    },
  },
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- XState v5 machine typing pattern
  types: {} as {
    context: SequencingContext;
    events: SequencingEvent;
  },
});
