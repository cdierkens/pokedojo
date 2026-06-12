import type { QuizQuestion } from '@pokedojo/types';

import { describe, expect, it } from 'vitest';
import { createActor } from 'xstate';

import { quizMachine } from './quiz-machine.js';

const makePool = (count: number): QuizQuestion[] =>
  Array.from({ length: count }, (_, i) => ({
    choices: [
      { id: 'a', isCorrect: false, text: 'Wrong' },
      { id: 'b', isCorrect: true, text: 'Right' },
      { id: 'c', isCorrect: false, text: 'Also wrong' },
    ],
    explanation: `Explanation for question ${i + 1}.`,
    id: `q${i + 1}`,
    question: `Question ${i + 1}?`,
  }));

describe('quizMachine', () => {
  it('starts in idle state', () => {
    const actor = createActor(quizMachine);
    actor.start();
    expect(actor.getSnapshot().value).toBe('idle');
    actor.stop();
  });

  it('transitions to presenting after START with drawn questions', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      passingScore: 0.8,
      questionPool: makePool(10),
      questionsPerAttempt: 3,
      type: 'START',
    });
    const snap = actor.getSnapshot();
    expect(snap.value).toBe('presenting');
    expect(snap.context.questions).toHaveLength(3);
    expect(snap.context.currentQuestionIndex).toBe(0);
    actor.stop();
  });

  it('shows feedback after answering a question', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      passingScore: 0.5,
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      type: 'START',
    });
    // Answer the first question
    actor.send({ choiceId: 'b', type: 'ANSWER' });
    const snap = actor.getSnapshot();
    expect(snap.value).toBe('feedback');
    expect(snap.context.lastAnswerCorrect).toBe(true);
    actor.stop();
  });

  it('advances to next question after CONTINUE from feedback', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      passingScore: 0.5,
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      type: 'START',
    });
    actor.send({ choiceId: 'b', type: 'ANSWER' });
    actor.send({ type: 'CONTINUE' });
    const snap = actor.getSnapshot();
    expect(snap.value).toBe('presenting');
    expect(snap.context.currentQuestionIndex).toBe(1);
    actor.stop();
  });

  it('reaches complete state after answering all questions', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      passingScore: 0.5,
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      type: 'START',
    });
    // Q1 correct
    actor.send({ choiceId: 'b', type: 'ANSWER' });
    actor.send({ type: 'CONTINUE' });
    // Q2 wrong
    actor.send({ choiceId: 'a', type: 'ANSWER' });
    actor.send({ type: 'CONTINUE' });

    const snap = actor.getSnapshot();
    expect(snap.value).toBe('complete');
    expect(snap.context.correctCount).toBe(1);
    expect(snap.context.totalCount).toBe(2);
    expect(snap.context.score).toBeCloseTo(0.5);
    actor.stop();
  });

  it('graduates when score meets passing threshold', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      passingScore: 0.5,
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      type: 'START',
    });
    // Both correct → 100%
    actor.send({ choiceId: 'b', type: 'ANSWER' });
    actor.send({ type: 'CONTINUE' });
    actor.send({ choiceId: 'b', type: 'ANSWER' });
    actor.send({ type: 'CONTINUE' });

    const snap = actor.getSnapshot();
    expect(snap.context.graduated).toBe(true);
  });

  it('does not graduate when score is below threshold', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      passingScore: 0.8,
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      type: 'START',
    });
    // 1 correct, 1 wrong → 50%
    actor.send({ choiceId: 'b', type: 'ANSWER' });
    actor.send({ type: 'CONTINUE' });
    actor.send({ choiceId: 'a', type: 'ANSWER' });
    actor.send({ type: 'CONTINUE' });

    const snap = actor.getSnapshot();
    expect(snap.context.graduated).toBe(false);
  });

  it('draws random subset from pool (no duplicates)', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      passingScore: 0.8,
      questionPool: makePool(20),
      questionsPerAttempt: 5,
      type: 'START',
    });
    const snap = actor.getSnapshot();
    const ids = snap.context.questions.map((q) => q.id);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(5);
    actor.stop();
  });

  it('tracks wrong answers correctly', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      passingScore: 0.8,
      questionPool: makePool(5),
      questionsPerAttempt: 1,
      type: 'START',
    });
    actor.send({ choiceId: 'a', type: 'ANSWER' }); // wrong
    const snap = actor.getSnapshot();
    expect(snap.context.lastAnswerCorrect).toBe(false);
    actor.stop();
  });
});
