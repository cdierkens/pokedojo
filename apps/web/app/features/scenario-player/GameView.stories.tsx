import type { BoardState } from "@pokedojo/types";
import type { Meta } from "@storybook/react";

import { useCallback, useState } from 'react';

import { Board } from "./Board.js";

interface GameState {
  opponentBoard: BoardState;
  opponentHandCount: number;
  playerBoard: BoardState;
  turnLabel: string;
}

const turn1: GameState = {
  opponentBoard: {
    active: "sv08-010",
    bench: [],
    deckCount: 60,
    discard: [],
    hand: [],
    prizes: 6,
  },
  opponentHandCount: 7,
  playerBoard: {
    active: "sv08-001",
    bench: [],
    deckCount: 54,
    discard: [],
    hand: ["sv04.5-091", "sv08-005", "sv08-007", "sv08-010", "sv08-015", "swsh3.5-62"],
    prizes: 6,
  },
  turnLabel: "Turn 1 — Your setup",
};

const turn1AfterUltraBall: GameState = {
  opponentBoard: {
    active: "sv08-010",
    bench: [],
    deckCount: 60,
    discard: [],
    hand: [],
    prizes: 6,
  },
  opponentHandCount: 7,
  playerBoard: {
    active: "sv08-001",
    bench: ["sv08-020"],
    deckCount: 53,
    discard: ["sv04.5-091", "swsh3.5-62"],
    hand: ["sv08-005", "sv08-007"],
    prizes: 6,
  },
  turnLabel: "Turn 1 — After Ultra Ball",
};

const turn2: GameState = {
  opponentBoard: {
    active: "sv08-010",
    bench: ["sv08-015"],
    deckCount: 59,
    discard: [],
    hand: [],
    prizes: 6,
  },
  opponentHandCount: 6,
  playerBoard: {
    active: "sv08-001",
    bench: ["sv08-020", "sv08-005"],
    deckCount: 52,
    discard: ["sv04.5-091", "swsh3.5-62", "sv08-015"],
    hand: ["sv08-007", "sv08-010"],
    prizes: 6,
  },
  turnLabel: "Turn 2 — Your move",
};

const turn3: GameState = {
  opponentBoard: {
    active: "sv08-010",
    bench: ["sv08-015", "sv08-007", "sv08-001"],
    deckCount: 55,
    discard: ["sv08-005"],
    hand: [],
    prizes: 6,
  },
  opponentHandCount: 4,
  playerBoard: {
    active: "sv08-001",
    bench: ["sv08-020", "sv08-005", "sv08-007"],
    deckCount: 48,
    discard: ["sv04.5-091", "swsh3.5-62", "sv08-015", "sv08-007"],
    hand: ["sv08-010"],
    prizes: 5,
  },
  turnLabel: "Turn 3 — Mid-game",
};

function GameView() {
  const [state, setState] = useState<GameState>(turn1);
  const [selectedCard, setSelectedCard] = useState<null | string>(null);
  const steps = [turn1, turn1AfterUltraBall, turn2, turn3];
  const currentIndex = steps.indexOf(state);

  const advance = useCallback(() => {
    if (currentIndex < steps.length - 1) {
      setState(steps[currentIndex + 1]);
      setSelectedCard(null);
    }
  }, [currentIndex]);

  const rewind = useCallback(() => {
    if (currentIndex > 0) {
      setState(steps[currentIndex - 1]);
      setSelectedCard(null);
    }
  }, [currentIndex]);

  return (
    <div className="min-h-screen bg-surface-base p-6">
      <div className="max-w-6xl mx-auto">
        {/* Controls */}
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-lg font-semibold text-content-primary">{state.turnLabel}</h2>
          <div className="flex gap-2">
            <button
              className="px-4 py-2 text-sm rounded-lg bg-surface-raised border border-border/50 text-content-primary disabled:opacity-30 disabled:cursor-not-allowed hover:bg-surface-sunken transition-colors"
              disabled={currentIndex === 0}
              onClick={rewind}
            >
              ← Back
            </button>
            <button
              className="px-4 py-2 text-sm rounded-lg bg-brand text-white disabled:opacity-30 disabled:cursor-not-allowed hover:bg-brand/90 transition-colors"
              disabled={currentIndex === steps.length - 1}
              onClick={advance}
            >
              Next →
            </button>
          </div>
        </div>

        {/* Step indicators */}
        <div className="flex gap-1 mb-6">
          {steps.map((step, i) => (
            <button
              className={`h-1 flex-1 rounded-full transition-colors ${
                i === currentIndex ? 'bg-brand' : i < currentIndex ? 'bg-brand/40' : 'bg-border/30'
              }`}
              key={i}
              onClick={() => { setState(step); setSelectedCard(null); }}
            />
          ))}
        </div>

        {/* Board */}
        <Board
          onCardClick={(id) => setSelectedCard(id === selectedCard ? null : id)}
          opponentBoard={state.opponentBoard}
          opponentHandCount={state.opponentHandCount}
          playerBoard={state.playerBoard}
        />

        {/* Selected card info */}
        {selectedCard && (
          <div className="mt-4 text-center text-sm text-content-muted">
            Selected: <span className="text-brand font-mono">{selectedCard}</span>
          </div>
        )}
      </div>
    </div>
  );
}

const meta: Meta = {
  parameters: { layout: "fullscreen" },
  tags: ["autodocs"],
  title: "Game View",
};
export default meta;

export const Interactive = {
  render: () => <GameView />,
};
