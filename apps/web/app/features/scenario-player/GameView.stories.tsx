import { useState, useCallback } from 'react';
import type { Meta } from "@storybook/react";
import { Board } from "./Board.js";
import { HandViewer } from "./HandViewer.js";
import type { BoardState } from "@pokedojo/types";

interface GameState {
  playerBoard: BoardState;
  opponentBoard: BoardState;
  opponentHandCount: number;
  turnLabel: string;
}

const turn1: GameState = {
  turnLabel: "Turn 1 — Your setup",
  playerBoard: {
    active: "sv08-001",
    bench: [],
    hand: ["sv04.5-091", "sv08-005", "sv08-007", "sv08-010", "sv08-015", "swsh3.5-62"],
    discard: [],
    prizes: 6,
    deckCount: 54,
  },
  opponentBoard: {
    active: "sv08-010",
    bench: [],
    hand: [],
    discard: [],
    prizes: 6,
    deckCount: 60,
  },
  opponentHandCount: 7,
};

const turn1AfterUltraBall: GameState = {
  turnLabel: "Turn 1 — After Ultra Ball",
  playerBoard: {
    active: "sv08-001",
    bench: ["sv08-020"],
    hand: ["sv08-005", "sv08-007"],
    discard: ["sv04.5-091", "swsh3.5-62"],
    prizes: 6,
    deckCount: 53,
  },
  opponentBoard: {
    active: "sv08-010",
    bench: [],
    hand: [],
    discard: [],
    prizes: 6,
    deckCount: 60,
  },
  opponentHandCount: 7,
};

const turn2: GameState = {
  turnLabel: "Turn 2 — Your move",
  playerBoard: {
    active: "sv08-001",
    bench: ["sv08-020", "sv08-005"],
    hand: ["sv08-007", "sv08-010"],
    discard: ["sv04.5-091", "swsh3.5-62", "sv08-015"],
    prizes: 6,
    deckCount: 52,
  },
  opponentBoard: {
    active: "sv08-010",
    bench: ["sv08-015"],
    hand: [],
    discard: [],
    prizes: 6,
    deckCount: 59,
  },
  opponentHandCount: 6,
};

const turn3: GameState = {
  turnLabel: "Turn 3 — Mid-game",
  playerBoard: {
    active: "sv08-001",
    bench: ["sv08-020", "sv08-005", "sv08-007"],
    hand: ["sv08-010"],
    discard: ["sv04.5-091", "swsh3.5-62", "sv08-015", "sv08-007"],
    prizes: 5,
    deckCount: 48,
  },
  opponentBoard: {
    active: "sv08-010",
    bench: ["sv08-015", "sv08-007", "sv08-001"],
    hand: [],
    discard: ["sv08-005"],
    prizes: 6,
    deckCount: 55,
  },
  opponentHandCount: 4,
};

function GameView() {
  const [state, setState] = useState<GameState>(turn1);
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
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
              onClick={rewind}
              disabled={currentIndex === 0}
              className="px-4 py-2 text-sm rounded-lg bg-surface-raised border border-border/50 text-content-primary disabled:opacity-30 disabled:cursor-not-allowed hover:bg-surface-sunken transition-colors"
            >
              ← Back
            </button>
            <button
              onClick={advance}
              disabled={currentIndex === steps.length - 1}
              className="px-4 py-2 text-sm rounded-lg bg-brand text-white disabled:opacity-30 disabled:cursor-not-allowed hover:bg-brand/90 transition-colors"
            >
              Next →
            </button>
          </div>
        </div>

        {/* Step indicators */}
        <div className="flex gap-1 mb-6">
          {steps.map((step, i) => (
            <button
              key={i}
              onClick={() => { setState(step); setSelectedCard(null); }}
              className={`h-1 flex-1 rounded-full transition-colors ${
                i === currentIndex ? 'bg-brand' : i < currentIndex ? 'bg-brand/40' : 'bg-border/30'
              }`}
            />
          ))}
        </div>

        {/* Board */}
        <Board
          playerBoard={state.playerBoard}
          opponentBoard={state.opponentBoard}
          opponentHandCount={state.opponentHandCount}
          onCardClick={(id) => setSelectedCard(id === selectedCard ? null : id)}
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
  title: "Game View",
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
};
export default meta;

export const Interactive = {
  render: () => <GameView />,
};
