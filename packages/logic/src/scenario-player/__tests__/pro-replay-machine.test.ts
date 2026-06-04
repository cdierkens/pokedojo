import type { ActionStep, ProReplayScenario, ReplayBoardState } from "@pokedojo/types";

import { describe, expect, it } from "vitest";
import { createActor } from "xstate";

import { proReplayMachine } from "../pro-replay-machine.js";


// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const makeBoard = (overrides?: Partial<ReplayBoardState>): ReplayBoardState => ({
  active: { cardId: "sv6-92", name: "Dreepy" },
  bench: [],
  deckCount: 53,
  discard: [],
  energyAttached: [],
  hand: [
    { cardId: "sv6-161", name: "Buddy-Buddy Poffin" },
    { cardId: "sv7-91", name: "Lillie's Clefairy" },
  ],
  prizes: 6,
  stadium: null,
  ...overrides,
});

const boardAfterPoffin: ReplayBoardState = {
  ...makeBoard(),
  bench: [{ cardId: "sv6-92", name: "Dreepy" }],
  hand: [{ cardId: "sv7-91", name: "Lillie's Clefairy" }],
};

const sampleActions: ActionStep[] = [
  {
    actionIndex: 0,
    boardAfter: boardAfterPoffin,
    correctAction: { cardId: "sv6-161", type: "PLAY_ITEM" },
    difficulty: "intermediate",
    explanation: {
      alternatives: [
        {
          action: { cardId: "sv7-91", type: "PLAY_SUPPORTER" },
          reasoning: "Drawing before thinning wastes draws",
        },
      ],
      why: "Search items thin the deck before draw supporters",
    },
  },
  {
    actionIndex: 1,
    boardAfter: {
      ...boardAfterPoffin,
      hand: [],
    },
    correctAction: { cardId: "sv7-91", type: "PLAY_SUPPORTER" },
    difficulty: "beginner",
    explanation: {
      alternatives: [],
      why: "Only card left in hand — straightforward play",
    },
  },
];

const sampleScenario: ProReplayScenario = {
  actions: sampleActions,
  decklists: {
    opponent: [{ cardId: "sv5-108", name: "Mega Lucario ex" }],
    player: [{ cardId: "sv6-92", name: "Dreepy" }],
  },
  description: "Turn 1 sequencing",
  difficulty: "intermediate",
  generatedAt: "2026-05-28T00:00:00Z",
  gymSlug: "play-like-a-pro",
  initialBoard: {
    opponent: makeBoard({ active: { cardId: "sv5-108", name: "Mega Lucario ex" } }),
    opponentHandCount: 7,
    player: makeBoard(),
  },
  runId: "test-run",
  slug: "yt:test:turn-1",
  sourceItemId: "yt:test",
  sourceMatch: {
    deckA: "Dragapult",
    deckB: "Mega Lucario",
    eventName: "LA Regionals 2026",
    playerA: "Nicholas Moffitt",
    playerB: "Xavier Phelan",
    stage: "Top 8",
    winner: "Nicholas Moffitt",
  },
  title: "Turn 1: Search before draw",
  turnNumber: 1,
  winnerSide: "a",
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("proReplayMachine", () => {
  it("starts in idle state", () => {
    const actor = createActor(proReplayMachine);
    actor.start();
    expect(actor.getSnapshot().value).toBe("idle");
    actor.stop();
  });

  it("transitions to presenting on LOAD_SCENARIO", () => {
    const actor = createActor(proReplayMachine);
    actor.start();
    actor.send({ scenario: sampleScenario, type: "LOAD_SCENARIO" });
    expect(actor.getSnapshot().value).toBe("presenting");
    expect(actor.getSnapshot().context.currentActionIndex).toBe(0);
    expect(actor.getSnapshot().context.playerBoard).toEqual(sampleScenario.initialBoard.player);
    actor.stop();
  });

  it("transitions to correct on correct PLAYER_ACTION", () => {
    const actor = createActor(proReplayMachine);
    actor.start();
    actor.send({ scenario: sampleScenario, type: "LOAD_SCENARIO" });
    // Send the correct action for step 0
    actor.send({ action: { cardId: "sv6-161", type: "PLAY_ITEM" }, type: "PLAYER_ACTION" });
    // Should go to "correct" state (not immediately advance)
    expect(actor.getSnapshot().value).toBe("correct");
    expect(actor.getSnapshot().context.score.correct).toBe(1);
    // Board hasn't changed yet
    expect(actor.getSnapshot().context.currentActionIndex).toBe(0);
    // Dismiss advances to next action
    actor.send({ type: "DISMISS_EXPLANATION" });
    expect(actor.getSnapshot().value).toBe("presenting");
    expect(actor.getSnapshot().context.currentActionIndex).toBe(1);
    expect(actor.getSnapshot().context.playerBoard).toEqual(boardAfterPoffin);
    actor.stop();
  });

  it("transitions to consequence on incorrect PLAYER_ACTION", () => {
    const actor = createActor(proReplayMachine);
    actor.start();
    actor.send({ scenario: sampleScenario, type: "LOAD_SCENARIO" });
    // Send wrong action
    actor.send({ action: { cardId: "sv7-91", type: "PLAY_SUPPORTER" }, type: "PLAYER_ACTION" });
    expect(actor.getSnapshot().value).toBe("consequence");
    actor.stop();
  });

  it("returns to same action on DISMISS_EXPLANATION from consequence (try again)", () => {
    const actor = createActor(proReplayMachine);
    actor.start();
    actor.send({ scenario: sampleScenario, type: "LOAD_SCENARIO" });
    actor.send({ action: { cardId: "sv7-91", type: "PLAY_SUPPORTER" }, type: "PLAYER_ACTION" });
    expect(actor.getSnapshot().value).toBe("consequence");
    actor.send({ type: "DISMISS_EXPLANATION" });
    // Wrong answer: stay on same action, player tries again
    expect(actor.getSnapshot().value).toBe("presenting");
    expect(actor.getSnapshot().context.currentActionIndex).toBe(0);
    expect(actor.getSnapshot().context.playerBoard).toEqual(sampleScenario.initialBoard.player);
    actor.stop();
  });

  it("transitions to complete when last action is correct", () => {
    const actor = createActor(proReplayMachine);
    actor.start();
    actor.send({ scenario: sampleScenario, type: "LOAD_SCENARIO" });
    // Step 0 correct → correct state → dismiss
    actor.send({ action: { cardId: "sv6-161", type: "PLAY_ITEM" }, type: "PLAYER_ACTION" });
    actor.send({ type: "DISMISS_EXPLANATION" });
    // Step 1 correct → correct state → dismiss → complete
    actor.send({ action: { cardId: "sv7-91", type: "PLAY_SUPPORTER" }, type: "PLAYER_ACTION" });
    expect(actor.getSnapshot().value).toBe("correct");
    actor.send({ type: "DISMISS_EXPLANATION" });
    expect(actor.getSnapshot().value).toBe("complete");
    actor.stop();
  });

  it("tracks score (correct/incorrect counts)", () => {
    const actor = createActor(proReplayMachine);
    actor.start();
    actor.send({ scenario: sampleScenario, type: "LOAD_SCENARIO" });
    // Step 0 wrong → consequence → dismiss → try again (same action)
    actor.send({ action: { cardId: "sv7-91", type: "PLAY_SUPPORTER" }, type: "PLAYER_ACTION" });
    actor.send({ type: "DISMISS_EXPLANATION" });
    // Step 0 correct this time → correct → dismiss → advance to step 1
    actor.send({ action: { cardId: "sv6-161", type: "PLAY_ITEM" }, type: "PLAYER_ACTION" });
    actor.send({ type: "DISMISS_EXPLANATION" });
    // Step 1 correct → correct → dismiss → complete
    actor.send({ action: { cardId: "sv7-91", type: "PLAY_SUPPORTER" }, type: "PLAYER_ACTION" });
    actor.send({ type: "DISMISS_EXPLANATION" });
    expect(actor.getSnapshot().value).toBe("complete");
    expect(actor.getSnapshot().context.score).toEqual({ correct: 2, incorrect: 1 });
    actor.stop();
  });
});
