import type { QuizQuestion } from '@pokedojo/types';

import { createActor } from 'xstate';
import { describe, expect, it } from 'vitest';

import { quizMachine } from './quiz-machine.js';

const makePool = (count: number): QuizQuestion[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `q${i + 1}`,
    question: `Question ${i + 1}?`,
    choices: [
      { id: 'a', text: 'Wrong', isCorrect: false },
      { id: 'b', text: 'Right', isCorrect: true },
      { id: 'c', text: 'Also wrong', isCorrect: false },
    ],
    explanation: `Explanation for question ${i + 1}.`,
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
      type: 'START',
      questionPool: makePool(10),
      questionsPerAttempt: 3,
      passingScore: 0.8,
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
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      passingScore: 0.5,
    });
    // Answer the first question
    actor.send({ type: 'ANSWER', choiceId: 'b' });
    const snap = actor.getSnapshot();
    expect(snap.value).toBe('feedback');
    expect(snap.context.lastAnswerCorrect).toBe(true);
    actor.stop();
  });

  it('advances to next question after CONTINUE from feedback', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      passingScore: 0.5,
    });
    actor.send({ type: 'ANSWER', choiceId: 'b' });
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
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      passingScore: 0.5,
    });
    // Q1 correct
    actor.send({ type: 'ANSWER', choiceId: 'b' });
    actor.send({ type: 'CONTINUE' });
    // Q2 wrong
    actor.send({ type: 'ANSWER', choiceId: 'a' });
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
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      passingScore: 0.5,
    });
    // Both correct → 100%
    actor.send({ type: 'ANSWER', choiceId: 'b' });
    actor.send({ type: 'CONTINUE' });
    actor.send({ type: 'ANSWER', choiceId: 'b' });
    actor.send({ type: 'CONTINUE' });

    const snap = actor.getSnapshot();
    expect(snap.context.graduated).toBe(true);
  });

  it('does not graduate when score is below threshold', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      passingScore: 0.8,
    });
    // 1 correct, 1 wrong → 50%
    actor.send({ type: 'ANSWER', choiceId: 'b' });
    actor.send({ type: 'CONTINUE' });
    actor.send({ type: 'ANSWER', choiceId: 'a' });
    actor.send({ type: 'CONTINUE' });

    const snap = actor.getSnapshot();
    expect(snap.context.graduated).toBe(false);
  });

  it('draws random subset from pool (no duplicates)', () => {
    const actor = createActor(quizMachine);
    actor.start();
    actor.send({
      type: 'START',
      questionPool: makePool(20),
      questionsPerAttempt: 5,
      passingScore: 0.8,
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
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 1,
      passingScore: 0.8,
    });
    actor.send({ type: 'ANSWER', choiceId: 'a' }); // wrong
    const snap = actor.getSnapshot();
    expect(snap.context.lastAnswerCorrect).toBe(false);
    actor.stop();
  });
});
