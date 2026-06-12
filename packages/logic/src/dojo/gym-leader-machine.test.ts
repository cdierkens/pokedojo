import { describe, expect, it } from 'vitest';
import { createActor } from 'xstate';

import { gymLeaderMachine } from './gym-leader-machine.js';

describe('gymLeaderMachine', () => {
  const makeGymLeader = () => ({
    parts: [
      { content: { explanation: 'Yes', isTrue: true, statement: 'True thing' }, format: 'true-false' as const },
      { content: { choices: [{ id: 'a', isCorrect: true, text: 'A' }], explanation: 'A.', question: 'Q?' }, format: 'quiz' as const },
      { content: { explanation: 'No', isTrue: false, statement: 'False thing' }, format: 'true-false' as const },
      { content: { actions: ['a', 'b'], correctOrder: ['a', 'b'] }, format: 'sequencing' as const },
      { content: { explanation: 'Yes', isTrue: true, statement: 'True' }, format: 'true-false' as const },
    ],
    passingScore: 0.6, // 3 of 5
    title: 'The Foundation Test',
  });

  it('starts in idle state', () => {
    const actor = createActor(gymLeaderMachine);
    actor.start();
    expect(actor.getSnapshot().value).toBe('idle');
    actor.stop();
  });

  it('transitions to presenting on START', () => {
    const actor = createActor(gymLeaderMachine);
    actor.start();
    actor.send({ gymLeader: makeGymLeader(), type: 'START' });
    const snap = actor.getSnapshot();
    expect(snap.value).toBe('presenting');
    expect(snap.context.currentPartIndex).toBe(0);
    expect(snap.context.parts).toHaveLength(5);
    actor.stop();
  });

  it('advances to next part on ANSWER_PART without showing feedback', () => {
    const actor = createActor(gymLeaderMachine);
    actor.start();
    actor.send({ gymLeader: makeGymLeader(), type: 'START' });
    actor.send({ correct: true, type: 'ANSWER_PART' });
    const snap = actor.getSnapshot();
    expect(snap.value).toBe('presenting');
    expect(snap.context.currentPartIndex).toBe(1);
    expect(snap.context.partResults).toEqual([true]);
    actor.stop();
  });

  it('reaches results after answering all 5 parts', () => {
    const actor = createActor(gymLeaderMachine);
    actor.start();
    actor.send({ gymLeader: makeGymLeader(), type: 'START' });
    actor.send({ correct: true, type: 'ANSWER_PART' });
    actor.send({ correct: true, type: 'ANSWER_PART' });
    actor.send({ correct: false, type: 'ANSWER_PART' });
    actor.send({ correct: true, type: 'ANSWER_PART' });
    actor.send({ correct: false, type: 'ANSWER_PART' });

    const snap = actor.getSnapshot();
    expect(snap.value).toBe('results');
    expect(snap.context.partResults).toEqual([true, true, false, true, false]);
    expect(snap.context.correctCount).toBe(3);
    expect(snap.context.passed).toBe(true); // 3/5 = 0.6 >= 0.6
    actor.stop();
  });

  it('fails when below passing score', () => {
    const actor = createActor(gymLeaderMachine);
    actor.start();
    actor.send({ gymLeader: makeGymLeader(), type: 'START' });
    actor.send({ correct: true, type: 'ANSWER_PART' });
    actor.send({ correct: false, type: 'ANSWER_PART' });
    actor.send({ correct: false, type: 'ANSWER_PART' });
    actor.send({ correct: false, type: 'ANSWER_PART' });
    actor.send({ correct: true, type: 'ANSWER_PART' });

    const snap = actor.getSnapshot();
    expect(snap.value).toBe('results');
    expect(snap.context.passed).toBe(false); // 2/5 = 0.4 < 0.6
    actor.stop();
  });

  it('does not give per-part feedback (no feedback state)', () => {
    const actor = createActor(gymLeaderMachine);
    actor.start();
    actor.send({ gymLeader: makeGymLeader(), type: 'START' });
    actor.send({ correct: true, type: 'ANSWER_PART' });
    // Should go straight to presenting part 2, never hit 'feedback'
    expect(actor.getSnapshot().value).toBe('presenting');
    actor.stop();
  });
});
