import type { BoardState, DecisionStep } from '@pokedojo/types';

import { useState } from 'react';

import { Board } from './Board.js';
import { CardDetail } from './CardDetail.js';
import { ChoicePanel } from './ChoicePanel.js';
import { ConsequenceOverlay } from './ConsequenceOverlay.js';
import { DiscardViewer } from './DiscardViewer.js';
import { useScenarioPlayer } from './useScenarioPlayer.js';

interface ScenarioPlayerProps {
  onLoadScenario: (slug: string) => Promise<{ boardState: BoardState; opponentBoard: BoardState; opponentHandCount: number; step: DecisionStep; }>;
  onSaveProgress: (snapshot: unknown) => Promise<void>;
  savedSnapshot: null | unknown;
  scenarioSlug: string;
  sessionId: string;
}

export function ScenarioPlayer(props: ScenarioPlayerProps) {
  const [selectedCard, setSelectedCard] = useState<null | string>(null);

  const {
    advance,
    closeDiscardViewer,
    discardViewer,
    inspectDiscard,
    playConsequence,
    selectChoice,
    state,
  } = useScenarioPlayer({
    onLoadScenario: props.onLoadScenario,
    onSaveProgress: props.onSaveProgress,
    scenarioSlug: props.scenarioSlug,
  });

  const { boardState, currentChoices, currentStep, opponentBoard, opponentHandCount, selectedChoice } = state.context;

  if (state.matches('idle') || state.matches('loading')) {
    return <LoadingView />;
  }

  if (state.matches('error')) {
    return <ErrorView />;
  }

  if (state.matches('complete')) {
    return <CompleteView />;
  }

  if (!currentStep || !boardState) return null;

  return (
    <div className="py-6">
      <Board
        onCardClick={(cardId) => setSelectedCard(cardId)}
        onDiscardInspect={(owner) => inspectDiscard(owner, [...(owner === 'player' ? boardState : opponentBoard).discard])}
        opponentBoard={opponentBoard}
        opponentHandCount={opponentHandCount}
        playerBoard={boardState}
      />

      {state.matches('presenting') && (
        <ChoicePanel
          choices={currentChoices}
          contextNarrative={currentStep.contextNarrative}
          onSelect={selectChoice}
          question={currentStep.question}
        />
      )}

      {state.matches('choosing') && selectedChoice && (
        <div className="text-center mt-6">
          <button
            className="px-6 py-3 bg-brand text-white rounded-lg font-medium hover:bg-brand/90 transition-colors"
            onClick={playConsequence}
          >
            See what happens
          </button>
        </div>
      )}

      {state.matches('consequence') && selectedChoice && (
        <ConsequenceOverlay choice={selectedChoice} onContinue={advance} />
      )}

      {discardViewer && (
        <DiscardViewer
          cardIds={discardViewer.cards}
          onClose={closeDiscardViewer}
        />
      )}

      {selectedCard && (
        <CardDetail
          cardId={selectedCard}
          onClose={() => setSelectedCard(null)}
        />
      )}
    </div>
  );
}

function CompleteView() {
  return (
    <div className="flex items-center justify-center min-h-[400px]">
      <div className="text-center">
        <h2 className="text-2xl font-bold text-content-primary mb-2">Scenario Complete!</h2>
        <p className="text-content-secondary">Great decision-making.</p>
      </div>
    </div>
  );
}

function ErrorView() {
  return (
    <div className="flex items-center justify-center min-h-[400px]">
      <div className="text-status-caution">Error loading scenario</div>
    </div>
  );
}

function LoadingView() {
  return (
    <div className="flex items-center justify-center min-h-[400px]">
      <div className="text-content-secondary">Loading scenario...</div>
    </div>
  );
}
