import type { TrueFalseQuestion } from '@pokedojo/types';

import { createActor } from 'xstate';
import { describe, expect, it } from 'vitest';

import { trueFalseMachine } from './true-false-machine.js';

const makePool = (count: number): TrueFalseQuestion[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `tf${i + 1}`,
    statement: `Statement ${i + 1} is true.`,
    isTrue: i % 2 === 0,
    explanation: `Explanation for statement ${i + 1}.`,
  }));

describe('trueFalseMachine', () => {
  it('starts in idle state', () => {
    const actor = createActor(trueFalseMachine);
    actor.start();
    expect(actor.getSnapshot().value).toBe('idle');
    actor.stop();
  });

  it('draws questions and transitions to presenting on START', () => {
    const actor = createActor(trueFalseMachine);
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
    actor.stop();
  });

  it('marks correct answer for true statement answered true', () => {
    const pool: TrueFalseQuestion[] = [
      { id: 'tf1', statement: 'True thing', isTrue: true, explanation: 'Yes.' },
    ];
    const actor = createActor(trueFalseMachine);
    actor.start();
    actor.send({ type: 'START', questionPool: pool, questionsPerAttempt: 1, passingScore: 0.5 });
    actor.send({ type: 'ANSWER', answer: true });
    expect(actor.getSnapshot().context.lastAnswerCorrect).toBe(true);
    actor.stop();
  });

  it('marks incorrect answer for true statement answered false', () => {
    const pool: TrueFalseQuestion[] = [
      { id: 'tf1', statement: 'True thing', isTrue: true, explanation: 'Yes.' },
    ];
    const actor = createActor(trueFalseMachine);
    actor.start();
    actor.send({ type: 'START', questionPool: pool, questionsPerAttempt: 1, passingScore: 0.5 });
    actor.send({ type: 'ANSWER', answer: false });
    expect(actor.getSnapshot().context.lastAnswerCorrect).toBe(false);
    actor.stop();
  });

  it('completes and graduates at 100%', () => {
    const pool: TrueFalseQuestion[] = [
      { id: 'tf1', statement: 'True', isTrue: true, explanation: 'Yes.' },
      { id: 'tf2', statement: 'Also true', isTrue: true, explanation: 'Yes.' },
    ];
    const actor = createActor(trueFalseMachine);
    actor.start();
    actor.send({ type: 'START', questionPool: pool, questionsPerAttempt: 2, passingScore: 0.5 });
    // Both are isTrue:true, so answer true for both
    actor.send({ type: 'ANSWER', answer: true });
    actor.send({ type: 'CONTINUE' });
    actor.send({ type: 'ANSWER', answer: true });
    actor.send({ type: 'CONTINUE' });

    const snap = actor.getSnapshot();
    expect(snap.value).toBe('complete');
    expect(snap.context.graduated).toBe(true);
    expect(snap.context.correctCount).toBe(2);
    actor.stop();
  });

  it('does not graduate below threshold', () => {
    const pool: TrueFalseQuestion[] = [
      { id: 'tf1', statement: 'True', isTrue: true, explanation: 'Yes.' },
      { id: 'tf2', statement: 'Also true', isTrue: true, explanation: 'Yes.' },
    ];
    const actor = createActor(trueFalseMachine);
    actor.start();
    actor.send({ type: 'START', questionPool: pool, questionsPerAttempt: 2, passingScore: 0.8 });
    // Get first right, second wrong
    actor.send({ type: 'ANSWER', answer: true });
    actor.send({ type: 'CONTINUE' });
    actor.send({ type: 'ANSWER', answer: false }); // wrong — isTrue is true
    actor.send({ type: 'CONTINUE' });

    const snap = actor.getSnapshot();
    expect(snap.context.graduated).toBe(false);
    expect(snap.context.score).toBeCloseTo(0.5);
    actor.stop();
  });
});
