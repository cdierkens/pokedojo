import type { BoardState } from "@pokedojo/types";
import type { ProReplayScenario, ReplayBoardState } from "@pokedojo/types";

import { Button } from "@pokedojo/ui";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";

import { Board } from "./Board.js";
import { Card } from "./Card.js";
import { CardDetail } from "./CardDetail.js";
import { useProReplayPlayer } from "./useProReplayPlayer.js";

interface ProReplayPlayerProps {
  scenario: null | ProReplayScenario;
}

/**
 * Convert a ReplayBoardState (with {cardId, name} objects) to the existing
 * BoardState format (with plain string cardIds) used by the Board component.
 */
function toBoardState(replay: ReplayBoardState): BoardState {
  return {
    active: replay.active.cardId,
    bench: replay.bench.map((c) => c.cardId),
    deckCount: replay.deckCount,
    discard: replay.discard.map((c) => c.cardId),
    hand: replay.hand.map((c) => c.cardId),
    prizes: replay.prizes,
  };
}

export function ProReplayPlayer({ scenario }: ProReplayPlayerProps) {
  const [selectedCard, setSelectedCard] = useState<null | string>(null);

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
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-content-secondary">Loading scenario...</div>
      </div>
    );
  }

  if (state === "complete") {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-content-primary mb-2">Scenario Complete!</h2>
          <div className="text-lg text-content-secondary mb-1" data-testid="score-display">
            {score.correct} correct / {score.incorrect} incorrect
          </div>
          <p className="text-content-muted text-sm">
            {score.correct}/{score.correct + score.incorrect} pro plays
          </p>
        </div>
      </div>
    );
  }

  // Convert replay board states to the format Board expects
  const playerBoardState: BoardState = playerBoard
    ? toBoardState(playerBoard)
    : { active: "", bench: [], deckCount: 0, discard: [], hand: [], prizes: 0 };

  const opponentBoardState: BoardState = opponentBoard
    ? toBoardState(opponentBoard)
    : { active: "", bench: [], deckCount: 0, discard: [], hand: [], prizes: 0 };

  const opponentHandCount = scenario.initialBoard.opponentHandCount;

  return (
    <div className="py-6">
      {/* Header: title + score + turn info */}
      <div className="flex items-center justify-between mb-4 px-2">
        <div>
          <h2 className="text-lg font-semibold text-content-primary">{scenario.title}</h2>
          <p className="text-sm text-content-muted">
            {scenario.sourceMatch.eventName} — {scenario.sourceMatch.stage}
          </p>
        </div>
        <div className="text-sm text-content-secondary" data-testid="score-display">
          <span className="text-status-positive">✓ {score.correct}</span>
          {" / "}
          <span className="text-status-caution">✗ {score.incorrect}</span>
        </div>
      </div>

      {/* Game board — reuses existing polished Board component */}
      <Board
        onCardClick={(cardId) => {
          if (state === "presenting" && playerBoard) {
            const handCard = playerBoard.hand.find((c) => c.cardId === cardId);
            if (handCard) {
              playerAction({ cardId: handCard.cardId, type: "PLAY_ITEM" });
              return;
            }
          }
          setSelectedCard(cardId);
        }}
        opponentBoard={opponentBoardState}
        opponentHandCount={opponentHandCount}
        playerBoard={playerBoardState}
      />

      {/* Player hand — always visible, prominent for decision making */}
      {state === "presenting" && playerBoard && (
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-4xl mx-auto mt-6"
          initial={{ opacity: 0, y: 20 }}
        >
          <div className="bg-surface-100 rounded-xl p-4 border border-border/50">
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="text-xs text-content-muted uppercase tracking-wider">Your Hand</p>
                <p className="text-sm text-content-secondary">
                  Action {(currentStep?.actionIndex ?? 0) + 1} of {scenario.actions.length} — What would the pro play?
                </p>
              </div>
              <Button
                onClick={() => playerAction({ type: "PASS" })}
                size="sm"
                variant="secondary"
              >
                End Turn / Pass
              </Button>
            </div>
            <div className="flex gap-3 flex-wrap justify-center">
              {playerBoard.hand.map((card) => (
                <motion.div
                  className="flex flex-col items-center gap-1 cursor-pointer"
                  key={card.cardId + "-" + card.name}
                  whileHover={{ scale: 1.05, y: -4 }}
                  whileTap={{ scale: 0.95 }}
                >
                  <Card
                    cardId={card.cardId}
                    onClick={() => playerAction({ cardId: card.cardId, type: "PLAY_ITEM" })}
                    size="md"
                  />
                  <span className="text-xs text-content-muted max-w-[64px] text-center truncate">
                    {card.name}
                  </span>
                </motion.div>
              ))}
            </div>
          </div>
        </motion.div>
      )}

      {/* Correct overlay — positive feedback showing what happened */}
      {state === "correct" && currentStep && (
        <AnimatePresence>
          <motion.div
            animate={{ opacity: 1 }}
            className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
            exit={{ opacity: 0 }}
            initial={{ opacity: 0 }}
          >
            <motion.div
              animate={{ scale: 1, y: 0 }}
              className="bg-surface-100 rounded-2xl p-8 max-w-lg w-full border border-border/50 shadow-2xl"
              exit={{ scale: 0.95, y: 20 }}
              initial={{ scale: 0.95, y: 20 }}
            >
              <div className="mb-4">
                <span className="inline-block px-2 py-1 rounded text-xs font-semibold bg-status-positive/20 text-status-positive">
                  ✓ Pro Play!
                </span>
                <span className="ml-2 text-sm text-content-secondary">
                  {currentStep.correctAction.cardId &&
                    playerBoard?.hand.find((c) => c.cardId === currentStep.correctAction.cardId)?.name}
                </span>
              </div>
              <p className="text-content-primary text-base mb-4">
                {currentStep.explanation.why}
              </p>
              <div className="mt-6 flex justify-end">
                <Button onClick={dismissExplanation} variant="brand">
                  Continue
                </Button>
              </div>
            </motion.div>
          </motion.div>
        </AnimatePresence>
      )}

      {/* Consequence overlay — when player made a wrong choice */}
      {state === "consequence" && currentStep && (
        <AnimatePresence>
          <motion.div
            animate={{ opacity: 1 }}
            className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
            exit={{ opacity: 0 }}
            initial={{ opacity: 0 }}
          >
            <motion.div
              animate={{ scale: 1, y: 0 }}
              className="bg-surface-100 rounded-2xl p-8 max-w-lg w-full border border-border/50 shadow-2xl"
              exit={{ scale: 0.95, y: 20 }}
              initial={{ scale: 0.95, y: 20 }}
            >
              <div className="mb-4">
                <span className="inline-block px-2 py-1 rounded text-xs font-semibold bg-status-caution/20 text-status-caution">
                  Not the Pro Play
                </span>
              </div>
              <p className="text-content-primary text-base mb-4">
                {currentStep.explanation.why}
              </p>
              {currentStep.explanation.alternatives.length > 0 && (
                <div className="bg-surface-200 rounded-lg p-4 border-l-4 border-brand mb-4">
                  <p className="text-content-secondary text-sm">
                    <span className="font-semibold text-content-primary">Your choice:</span>{" "}
                    {currentStep.explanation.alternatives[0].reasoning}
                  </p>
                </div>
              )}
              <div className="mt-6 flex justify-end">
                <Button onClick={dismissExplanation} variant="brand">
                  Continue
                </Button>
              </div>
            </motion.div>
          </motion.div>
        </AnimatePresence>
      )}

      {/* Card detail modal */}
      {selectedCard && (
        <CardDetail
          cardId={selectedCard}
          onClose={() => setSelectedCard(null)}
        />
      )}
    </div>
  );
}
