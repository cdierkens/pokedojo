import type { SequencingQuestion } from '@pokedojo/types';

import { createActor } from 'xstate';
import { describe, expect, it } from 'vitest';

import { sequencingMachine } from './sequencing-machine.js';

const makePool = (count: number): SequencingQuestion[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `seq${i + 1}`,
    setup: `Scenario ${i + 1}`,
    boardState: {
      active: 'charizard-ex',
      bench: ['pidgey'],
      deckCount: 45,
      discard: [],
      hand: ['ultra-ball', 'professors-research', 'rare-candy'],
      prizes: 6,
    },
    actions: [
      { id: 'a1', text: 'Play Ultra Ball', correctPosition: 1 },
      { id: 'a2', text: 'Play Rare Candy', correctPosition: 2 },
      { id: 'a3', text: "Play Professor's Research", correctPosition: 3 },
    ],
    explanation: 'Thin before draw.',
  }));

describe('sequencingMachine', () => {
  it('starts in idle state', () => {
    const actor = createActor(sequencingMachine);
    actor.start();
    expect(actor.getSnapshot().value).toBe('idle');
    actor.stop();
  });

  it('draws questions and transitions to presenting on START', () => {
    const actor = createActor(sequencingMachine);
    actor.start();
    actor.send({
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 2,
      passingScore: 0.5,
    });
    const snap = actor.getSnapshot();
    expect(snap.value).toBe('presenting');
    expect(snap.context.questions).toHaveLength(2);
    expect(snap.context.selectedOrder).toEqual([]);
    actor.stop();
  });

  it('builds selectedOrder as actions are placed', () => {
    const actor = createActor(sequencingMachine);
    actor.start();
    actor.send({
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 1,
      passingScore: 0.5,
    });
    actor.send({ type: 'PLACE_ACTION', actionId: 'a1' });
    expect(actor.getSnapshot().context.selectedOrder).toEqual(['a1']);

    actor.send({ type: 'PLACE_ACTION', actionId: 'a3' });
    expect(actor.getSnapshot().context.selectedOrder).toEqual(['a1', 'a3']);
    actor.stop();
  });

  it('allows removing a placed action', () => {
    const actor = createActor(sequencingMachine);
    actor.start();
    actor.send({
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 1,
      passingScore: 0.5,
    });
    actor.send({ type: 'PLACE_ACTION', actionId: 'a1' });
    actor.send({ type: 'PLACE_ACTION', actionId: 'a2' });
    actor.send({ type: 'REMOVE_ACTION', actionId: 'a1' });
    expect(actor.getSnapshot().context.selectedOrder).toEqual(['a2']);
    actor.stop();
  });

  it('transitions to feedback on SUBMIT with correct order', () => {
    const actor = createActor(sequencingMachine);
    actor.start();
    actor.send({
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 1,
      passingScore: 0.5,
    });
    actor.send({ type: 'PLACE_ACTION', actionId: 'a1' });
    actor.send({ type: 'PLACE_ACTION', actionId: 'a2' });
    actor.send({ type: 'PLACE_ACTION', actionId: 'a3' });
    actor.send({ type: 'SUBMIT' });

    const snap = actor.getSnapshot();
    expect(snap.value).toBe('feedback');
    expect(snap.context.lastAnswerCorrect).toBe(true);
    actor.stop();
  });

  it('marks wrong order as incorrect', () => {
    const actor = createActor(sequencingMachine);
    actor.start();
    actor.send({
      type: 'START',
      questionPool: makePool(5),
      questionsPerAttempt: 1,
      passingScore: 0.5,
    });
    actor.send({ type: 'PLACE_ACTION', actionId: 'a3' });
    actor.send({ type: 'PLACE_ACTION', actionId: 'a1' });
    actor.send({ type: 'PLACE_ACTION', actionId: 'a2' });
    actor.send({ type: 'SUBMIT' });

    const snap = actor.getSnapshot();
    expect(snap.value).toBe('feedback');
    expect(snap.context.lastAnswerCorrect).toBe(false);
    actor.stop();
  });

  it('completes and computes score after all questions', () => {
    // Use identical action IDs across both questions so shuffle order doesn't matter
    const makeQ = (id: string): SequencingQuestion => ({
      id,
      setup: id,
      boardState: { active: 'a', bench: [], deckCount: 50, discard: [], hand: [], prizes: 6 },
      actions: [
        { id: 'first', text: 'First', correctPosition: 1 },
        { id: 'second', text: 'Second', correctPosition: 2 },
      ],
      explanation: 'First then second.',
    });
    const actor = createActor(sequencingMachine);
    actor.start();
    actor.send({
      type: 'START',
      questionPool: [makeQ('seq1'), makeQ('seq2')],
      questionsPerAttempt: 2,
      passingScore: 0.5,
    });

    // Q1 correct order
    actor.send({ type: 'PLACE_ACTION', actionId: 'first' });
    actor.send({ type: 'PLACE_ACTION', actionId: 'second' });
    actor.send({ type: 'SUBMIT' });
    actor.send({ type: 'CONTINUE' });

    // Q2 wrong order
    actor.send({ type: 'PLACE_ACTION', actionId: 'second' });
    actor.send({ type: 'PLACE_ACTION', actionId: 'first' });
    actor.send({ type: 'SUBMIT' });
    actor.send({ type: 'CONTINUE' });

    const snap = actor.getSnapshot();
    expect(snap.value).toBe('complete');
    expect(snap.context.correctCount).toBe(1);
    expect(snap.context.score).toBeCloseTo(0.5);
    expect(snap.context.graduated).toBe(true); // 0.5 >= 0.5
    actor.stop();
  });
});
