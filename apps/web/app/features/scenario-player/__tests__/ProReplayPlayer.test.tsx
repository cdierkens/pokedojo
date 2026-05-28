import type { ProReplayScenario, ReplayBoardState } from "@pokedojo/types";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProReplayPlayer } from "../ProReplayPlayer.js";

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

const sampleScenario: ProReplayScenario = {
  actions: [
    {
      actionIndex: 0,
      boardAfter: makeBoard({ bench: [{ cardId: "sv6-92", name: "Dreepy" }] }),
      correctAction: { cardId: "sv6-161", type: "PLAY_ITEM" },
      difficulty: "intermediate",
      explanation: {
        alternatives: [],
        why: "Search items thin the deck before draw supporters",
      },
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

describe("ProReplayPlayer", () => {
  it("renders loading state initially", () => {
    render(<ProReplayPlayer scenario={null} />);
    expect(screen.getByText(/loading/i)).toBeInTheDocument();
  });

  it("renders the board when scenario is provided", () => {
    render(<ProReplayPlayer scenario={sampleScenario} />);
    // Should show the scenario title somewhere
    expect(screen.getByText("Turn 1: Search before draw")).toBeInTheDocument();
  });

  it("renders score display", () => {
    render(<ProReplayPlayer scenario={sampleScenario} />);
    expect(screen.getByTestId("score-display")).toBeInTheDocument();
  });
});
