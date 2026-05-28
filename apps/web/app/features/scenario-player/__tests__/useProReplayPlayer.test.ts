import type { ProReplayScenario, ReplayBoardState } from "@pokedojo/types";

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useProReplayPlayer } from "../useProReplayPlayer.js";

// ---------------------------------------------------------------------------
// Fixtures (same as machine test)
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

const sampleScenario: ProReplayScenario = {
  actions: [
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
      boardAfter: { ...boardAfterPoffin, hand: [] },
      correctAction: { cardId: "sv7-91", type: "PLAY_SUPPORTER" },
      difficulty: "beginner",
      explanation: { alternatives: [], why: "Only card left in hand" },
    },
  ],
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

describe("useProReplayPlayer", () => {
  it("exposes state and actions", () => {
    const { result } = renderHook(() => useProReplayPlayer());
    expect(result.current.state).toBe("idle");
    expect(result.current.playerAction).toBeTypeOf("function");
    expect(result.current.dismissExplanation).toBeTypeOf("function");
    expect(result.current.loadScenario).toBeTypeOf("function");
  });

  it("loads scenario and transitions to presenting", () => {
    const { result } = renderHook(() => useProReplayPlayer());
    act(() => {
      result.current.loadScenario(sampleScenario);
    });
    expect(result.current.state).toBe("presenting");
    expect(result.current.playerBoard).toEqual(sampleScenario.initialBoard.player);
    expect(result.current.currentStep).toEqual(sampleScenario.actions[0]);
  });

  it("score starts at 0/0 and updates on actions", () => {
    const { result } = renderHook(() => useProReplayPlayer());
    act(() => result.current.loadScenario(sampleScenario));
    expect(result.current.score).toEqual({ correct: 0, incorrect: 0 });

    act(() => result.current.playerAction({ cardId: "sv6-161", type: "PLAY_ITEM" }));
    expect(result.current.score).toEqual({ correct: 1, incorrect: 0 });
  });

  it("provides currentStep for the current action index", () => {
    const { result } = renderHook(() => useProReplayPlayer());
    act(() => result.current.loadScenario(sampleScenario));
    expect(result.current.currentStep?.actionIndex).toBe(0);

    act(() => result.current.playerAction({ cardId: "sv6-161", type: "PLAY_ITEM" }));
    // Now in "correct" state — still showing step 0 explanation
    expect(result.current.state).toBe("correct");
    expect(result.current.currentStep?.actionIndex).toBe(0);
    // Dismiss advances to step 1
    act(() => result.current.dismissExplanation());
    expect(result.current.currentStep?.actionIndex).toBe(1);
  });
});
