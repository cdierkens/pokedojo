import type { ProReplayScenario } from "@pokedojo/types";

import { useEffect } from "react";

import { useProReplayPlayer } from "./useProReplayPlayer.js";

interface ProReplayPlayerProps {
  scenario: null | ProReplayScenario;
}

export function ProReplayPlayer({ scenario }: ProReplayPlayerProps) {
  const {
    currentStep,
    dismissExplanation,
    loadScenario,
    opponentBoard,
    playerAction,
    playerBoard,
    score,
    state,
  } = useProReplayPlayer();

  useEffect(() => {
    if (scenario) {
      loadScenario(scenario);
    }
  }, [scenario, loadScenario]);

  if (state === "idle" || !scenario) {
    return <div className="flex items-center justify-center p-8 text-gray-400">Loading...</div>;
  }

  if (state === "complete") {
    return (
      <div className="flex flex-col items-center gap-4 p-8">
        <h2 className="text-xl font-bold">Scenario Complete!</h2>
        <div className="text-lg" data-testid="score-display">
          {score.correct} correct / {score.incorrect} incorrect
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header: title + score */}
      <div className="flex items-center justify-between px-4 py-2">
        <h2 className="text-lg font-semibold">{scenario.title}</h2>
        <div className="text-sm text-gray-500" data-testid="score-display">
          ✓ {score.correct} / ✗ {score.incorrect}
        </div>
      </div>

      {/* Opponent board */}
      {opponentBoard && (
        <div className="rounded-lg border border-gray-700 bg-gray-900/50 p-3">
          <div className="mb-1 text-xs text-gray-500">Opponent</div>
          <div className="text-sm">
            Active: {opponentBoard.active.name} | Bench: {opponentBoard.bench.length}
          </div>
        </div>
      )}

      {/* Player board */}
      {playerBoard && (
        <div className="rounded-lg border border-blue-700 bg-blue-900/20 p-3">
          <div className="mb-1 text-xs text-blue-400">Your Board</div>
          <div className="text-sm">
            Active: {playerBoard.active.name} | Hand: {playerBoard.hand.length} cards
          </div>
          {/* Hand cards — clickable */}
          <div className="mt-2 flex gap-2">
            {playerBoard.hand.map((card) => (
              <button
                className="rounded border border-gray-600 px-2 py-1 text-xs hover:border-yellow-400 hover:bg-yellow-400/10"
                key={card.cardId}
                onClick={() => playerAction({ cardId: card.cardId, type: "PLAY_ITEM" })}
                type="button"
              >
                {card.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Pass button */}
      <button
        className="self-end rounded bg-gray-700 px-4 py-2 text-sm hover:bg-gray-600"
        onClick={() => playerAction({ type: "PASS" })}
        type="button"
      >
        End Turn
      </button>

      {/* Consequence overlay */}
      {state === "consequence" && currentStep && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="max-w-md rounded-lg bg-gray-800 p-6">
            <h3 className="mb-2 text-lg font-bold text-red-400">Not quite!</h3>
            <p className="mb-4 text-sm text-gray-300">{currentStep.explanation.why}</p>
            <button
              className="rounded bg-blue-600 px-4 py-2 text-sm hover:bg-blue-500"
              onClick={dismissExplanation}
              type="button"
            >
              Continue
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
