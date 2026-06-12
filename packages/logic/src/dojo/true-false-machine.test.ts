import type { TrueFalseQuestion } from '@pokedojo/types';

import { describe, expect, it } from 'vitest';
import { createActor } from 'xstate';

import { trueFalseMachine } from './true-false-machine.js';

const makePool = (count: number): TrueFalseQuestion[] =>
  Array.from({ length: count }, (_, i) => ({
    explanation: `Explanation for statement ${i + 1}.`,
    id: `tf${i + 1}`,
    isTrue: i % 2 === 0,
    statement: `Statement ${i + 1} is true.`,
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
      passingScore: 0.8,
      questionPool: makePool(10),
      questionsPerAttempt: 3,
      type: 'START',
    });
    const snap = actor.getSnapshot();
    expect(snap.value).toBe('presenting');
    expect(snap.context.questions).toHaveLength(3);
    actor.stop();
  });

  it('marks correct answer for true statement answered true', () => {
    const pool: TrueFalseQuestion[] = [
      { explanation: 'Yes.', id: 'tf1', isTrue: true, statement: 'True thing' },
    ];
    const actor = createActor(trueFalseMachine);
    actor.start();
    actor.send({ passingScore: 0.5, questionPool: pool, questionsPerAttempt: 1, type: 'START' });
    actor.send({ answer: true, type: 'ANSWER' });
    expect(actor.getSnapshot().context.lastAnswerCorrect).toBe(true);
    actor.stop();
  });

  it('marks incorrect answer for true statement answered false', () => {
    const pool: TrueFalseQuestion[] = [
      { explanation: 'Yes.', id: 'tf1', isTrue: true, statement: 'True thing' },
    ];
    const actor = createActor(trueFalseMachine);
    actor.start();
    actor.send({ passingScore: 0.5, questionPool: pool, questionsPerAttempt: 1, type: 'START' });
    actor.send({ answer: false, type: 'ANSWER' });
    expect(actor.getSnapshot().context.lastAnswerCorrect).toBe(false);
    actor.stop();
  });

  it('completes and graduates at 100%', () => {
    const pool: TrueFalseQuestion[] = [
      { explanation: 'Yes.', id: 'tf1', isTrue: true, statement: 'True' },
      { explanation: 'Yes.', id: 'tf2', isTrue: true, statement: 'Also true' },
    ];
    const actor = createActor(trueFalseMachine);
    actor.start();
    actor.send({ passingScore: 0.5, questionPool: pool, questionsPerAttempt: 2, type: 'START' });
    // Both are isTrue:true, so answer true for both
    actor.send({ answer: true, type: 'ANSWER' });
    actor.send({ type: 'CONTINUE' });
    actor.send({ answer: true, type: 'ANSWER' });
    actor.send({ type: 'CONTINUE' });

    const snap = actor.getSnapshot();
    expect(snap.value).toBe('complete');
    expect(snap.context.graduated).toBe(true);
    expect(snap.context.correctCount).toBe(2);
    actor.stop();
  });

  it('does not graduate below threshold', () => {
    const pool: TrueFalseQuestion[] = [
      { explanation: 'Yes.', id: 'tf1', isTrue: true, statement: 'True' },
      { explanation: 'Yes.', id: 'tf2', isTrue: true, statement: 'Also true' },
    ];
    const actor = createActor(trueFalseMachine);
    actor.start();
    actor.send({ passingScore: 0.8, questionPool: pool, questionsPerAttempt: 2, type: 'START' });
    // Get first right, second wrong
    actor.send({ answer: true, type: 'ANSWER' });
    actor.send({ type: 'CONTINUE' });
    actor.send({ answer: false, type: 'ANSWER' }); // wrong — isTrue is true
    actor.send({ type: 'CONTINUE' });

    const snap = actor.getSnapshot();
    expect(snap.context.graduated).toBe(false);
    expect(snap.context.score).toBeCloseTo(0.5);
    actor.stop();
  });
});
