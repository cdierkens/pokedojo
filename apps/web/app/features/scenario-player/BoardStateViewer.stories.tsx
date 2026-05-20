import { useState } from 'react';
import type { Meta, StoryObj } from "@storybook/react";
import { Board } from "./Board.js";
import type { BoardState } from "@pokedojo/types";

const defaultState = {
  playerBoard: {
    active: "sv08-001",
    bench: ["sv08-005", "sv08-007"],
    hand: ["sv04.5-091", "sv08-010", "sv08-015", "swsh3.5-62"],
    discard: ["sv08-020"],
    prizes: 6,
    deckCount: 47,
  },
  opponentBoard: {
    active: "sv08-010",
    bench: ["sv08-015", "sv08-007"],
    hand: [],
    discard: [],
    prizes: 6,
    deckCount: 53,
  },
  opponentHandCount: 6,
};

function BoardStateEditor() {
  const [json, setJson] = useState(JSON.stringify(defaultState, null, 2));
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<{
    playerBoard: BoardState;
    opponentBoard: BoardState;
    opponentHandCount: number;
  }>(defaultState);

  const handleApply = () => {
    try {
      const parsed = JSON.parse(json);
      if (!parsed.playerBoard || !parsed.opponentBoard) {
        setError('JSON must have "playerBoard" and "opponentBoard"');
        return;
      }
      setState(parsed);
      setError(null);
    } catch {
      setError('Invalid JSON');
    }
  };

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-content-primary">Paste XState Snapshot JSON</h3>
        <button
          onClick={handleApply}
          className="px-3 py-1 bg-brand text-white text-sm rounded hover:bg-brand/90"
        >
          Apply
        </button>
      </div>
      {error && (
        <div className="text-status-caution text-sm bg-status-caution/10 px-3 py-2 rounded">
          {error}
        </div>
      )}
      <textarea
        value={json}
        onChange={(e) => setJson(e.target.value)}
        className="w-full h-48 font-mono text-xs bg-surface-200 text-content-primary p-3 rounded border border-border/50"
        spellCheck={false}
      />
      <Board
        playerBoard={state.playerBoard}
        opponentBoard={state.opponentBoard}
        opponentHandCount={state.opponentHandCount}
        onCardClick={(id) => console.log('Card clicked:', id)}
      />
    </div>
  );
}

const meta: Meta = {
  title: "ScenarioPlayer/Board State Viewer",
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

export const Interactive: Story = {
  render: () => <BoardStateEditor />,
};
