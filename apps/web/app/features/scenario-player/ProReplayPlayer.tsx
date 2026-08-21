import type { BoardState } from "@pokedojo/types";
import type { ProReplayScenario, ReplayBoardState } from "@pokedojo/types";

import { PageSpinner, Button as UiButton } from "@pokedojo/ui";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Button, Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";

import { Board } from "./Board.js";
import { Card } from "./Card.js";
import { CardDetail } from "./CardDetail.js";
import { useProReplayPlayer } from "./useProReplayPlayer.js";

interface ProReplayPlayerProps {
  scenario: null | ProReplayScenario;
}

export function ProReplayPlayer({ scenario }: ProReplayPlayerProps) {
  const [selectedCard, setSelectedCard] = useState<null | string>(null);
  const [discardOwner, setDiscardOwner] = useState<"opponent" | "player" | null>(null);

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
        <PageSpinner label="Loading scenario…" />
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
          <p className="text-content-subtle text-sm">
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
          <p className="text-sm text-content-subtle">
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
          setSelectedCard(cardId);
        }}
        onDiscardInspect={(owner) => setDiscardOwner(owner)}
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
          <div className="bg-surface-raised rounded-xl p-4 border border-border/50">
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="text-xs text-content-subtle uppercase tracking-wider">Your Hand</p>
                <p className="text-sm text-content-secondary">
                  Action {(currentStep?.actionIndex ?? 0) + 1} of {scenario.actions.length} — What would the pro play?
                </p>
              </div>
              <UiButton
                onClick={() => playerAction({ type: "PASS" })}
                size="sm"
                variant="secondary"
              >
                End Turn / Pass
              </UiButton>
            </div>
            <div className="flex gap-3 flex-wrap justify-center">
              {playerBoard.hand.map((card) => (
                <motion.button
                  className="flex flex-col items-center gap-1 cursor-pointer rounded-lg focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-accent ring-offset-surface-raised p-1"
                  key={card.cardId + "-" + card.name}
                  onClick={() => playerAction({ cardId: card.cardId, type: "PLAY_ITEM" })}
                  type="button"
                  whileHover={{ scale: 1.05, y: -4 }}
                  whileTap={{ scale: 0.95 }}
                >
                  <Card
                    cardId={card.cardId}
                    size="md"
                  />
                  <span className="text-xs text-content-subtle max-w-[64px] text-center truncate">
                    {card.name}
                  </span>
                </motion.button>
              ))}
            </div>
          </div>
        </motion.div>
      )}

      {/* Correct overlay — proper modal with keyboard trap */}
      <ModalOverlay
        className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/80 entering:animate-in entering:fade-in exiting:animate-out exiting:fade-out"
        isDismissable
        isOpen={state === "correct" && currentStep != null}
        onOpenChange={(open) => { if (!open) dismissExplanation(); }}
      >
        <Modal className="relative max-w-lg w-full mx-4 entering:animate-in entering:zoom-in-95 exiting:animate-out exiting:zoom-out-95" style={{ outline: "none" }}>
          <Dialog aria-label="Correct play feedback" className="outline-none bg-surface-raised rounded-2xl p-8 border border-border/50 shadow-2xl">
            {({ close }) => (
              <>
                <Heading className="sr-only" slot="title">Pro Play!</Heading>
                <div className="mb-4">
                  <span className="inline-block px-2 py-1 rounded text-xs font-semibold bg-status-positive/20 text-status-positive">
                    ✓ Pro Play!
                  </span>
                  <span className="ml-2 text-sm text-content-secondary">
                    {currentStep?.correctAction.cardId &&
                      playerBoard?.hand.find((c) => c.cardId === currentStep.correctAction.cardId)?.name}
                  </span>
                </div>
                <p className="text-content-primary text-base mb-4">
                  {currentStep?.explanation.why}
                </p>
                <div className="mt-6 flex justify-end">
                  <Button
                    autoFocus
                    className="px-4 py-2 rounded-lg bg-brand text-brand-foreground font-medium hover:bg-brand-accent focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-accent ring-offset-surface-raised"
                    onPress={close}
                  >
                    Continue
                  </Button>
                </div>
              </>
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>

      {/* Consequence overlay — proper modal with keyboard trap */}
      <ModalOverlay
        className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/80 entering:animate-in entering:fade-in exiting:animate-out exiting:fade-out"
        isDismissable
        isOpen={state === "consequence" && currentStep != null}
        onOpenChange={(open) => { if (!open) dismissExplanation(); }}
      >
        <Modal className="relative max-w-lg w-full mx-4 entering:animate-in entering:zoom-in-95 exiting:animate-out exiting:zoom-out-95" style={{ outline: "none" }}>
          <Dialog aria-label="Incorrect play feedback" className="outline-none bg-surface-raised rounded-2xl p-8 border border-border/50 shadow-2xl">
            {({ close }) => (
              <>
                <Heading className="sr-only" slot="title">Not the Pro Play</Heading>
                <div className="mb-4">
                  <span className="inline-block px-2 py-1 rounded text-xs font-semibold bg-status-caution/20 text-status-caution">
                    Not the Pro Play
                  </span>
                </div>
                <p className="text-content-primary text-base mb-4">
                  {currentStep?.explanation.why}
                </p>
                {currentStep?.explanation.alternatives && currentStep.explanation.alternatives.length > 0 && (
                  <div className="bg-surface-subdued rounded-lg p-4 border-l-4 border-brand mb-4">
                    <p className="text-content-secondary text-sm">
                      <span className="font-semibold text-content-primary">Your choice:</span>{" "}
                      {currentStep.explanation.alternatives[0].reasoning}
                    </p>
                  </div>
                )}
                <div className="mt-6 flex justify-end">
                  <Button
                    autoFocus
                    className="px-4 py-2 rounded-lg bg-brand text-brand-foreground font-medium hover:bg-brand-accent focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-accent ring-offset-surface-raised"
                    onPress={close}
                  >
                    Try Again
                  </Button>
                </div>
              </>
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>

      {/* Discard pile modal */}
      <ModalOverlay
        className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/80 entering:animate-in entering:fade-in exiting:animate-out exiting:fade-out"
        isDismissable
        isOpen={discardOwner != null}
        onOpenChange={(open) => { if (!open) setDiscardOwner(null); }}
      >
        <Modal className="relative max-w-md w-full mx-4 entering:animate-in entering:zoom-in-95 exiting:animate-out exiting:zoom-out-95" style={{ outline: "none" }}>
          <Dialog aria-label="Discard pile" className="outline-none bg-surface-raised rounded-2xl p-6 border border-border/50 shadow-2xl">
            {({ close }) => {
              const discardCards = discardOwner === "player"
                ? (playerBoard?.discard ?? [])
                : (opponentBoard?.discard ?? []);
              return (
                <>
                  <Heading className="text-lg font-semibold text-content-primary mb-4" slot="title">
                    {discardOwner === "player" ? "Your" : "Opponent's"} Discard Pile ({discardCards.length})
                  </Heading>
                  {discardCards.length === 0 ? (
                    <p className="text-content-subtle text-sm">No cards in discard.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2 justify-center max-h-[60vh] overflow-y-auto">
                      {discardCards.map((card, i) => (
                        <div className="flex flex-col items-center gap-1" key={`${card.cardId}-${i}`}>
                          <Card cardId={card.cardId} size="sm" />
                          <span className="text-xs text-content-subtle max-w-[48px] text-center truncate">
                            {card.name}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-6 flex justify-end">
                    <Button
                      autoFocus
                      className="px-4 py-2 rounded-lg bg-surface-subdued text-content-primary font-medium hover:bg-surface-sunken focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-accent ring-offset-surface-raised"
                      onPress={close}
                    >
                      Close
                    </Button>
                  </div>
                </>
              );
            }}
          </Dialog>
        </Modal>
      </ModalOverlay>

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

/**
 * Convert a ReplayBoardState (with {cardId, name} objects) to the existing
 * BoardState format (with plain string cardIds) used by the Board component.
 */
function toBoardState(replay: ReplayBoardState): BoardState {
  return {
    active: replay.active?.cardId ?? "",
    bench: replay.bench.map((c) => c.cardId),
    deckCount: replay.deckCount,
    discard: replay.discard.map((c) => c.cardId),
    hand: replay.hand.map((c) => c.cardId),
    prizes: replay.prizes,
  };
}
