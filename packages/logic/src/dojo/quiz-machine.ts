import type { QuizQuestion } from '@pokedojo/types';

import { assign, createMachine } from 'xstate';

export interface QuizContext {
  correctCount: number;
  currentQuestionIndex: number;
  graduated: boolean;
  lastAnswerCorrect: boolean | null;
  passingScore: number;
  questions: QuizQuestion[];
  score: number;
  totalCount: number;
}

export type QuizEvent =
  | { choiceId: string; type: 'ANSWER' }
  | { passingScore: number; questionPool: QuizQuestion[]; questionsPerAttempt: number; type: 'START' }
  | { type: 'CONTINUE' };

function drawQuestions(pool: QuizQuestion[], count: number): QuizQuestion[] {
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.min(count, pool.length));
}

export const quizMachine = createMachine({
  context: {
    correctCount: 0,
    currentQuestionIndex: 0,
    graduated: false,
    lastAnswerCorrect: null,
    passingScore: 0.8,
    questions: [],
    score: 0,
    totalCount: 0,
  },
  id: 'quiz',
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
            totalCount: 0,
          })),
          target: 'presenting',
        },
      },
    },
    presenting: {
      on: {
        ANSWER: {
          actions: assign(({ context, event }) => {
            const question = context.questions[context.currentQuestionIndex];
            const isCorrect = question.choices.some(
              (c) => c.id === event.choiceId && c.isCorrect,
            );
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
    context: QuizContext;
    events: QuizEvent;
  },
});
