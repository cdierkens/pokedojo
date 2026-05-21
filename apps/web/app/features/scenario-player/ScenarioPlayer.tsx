import { useState } from 'react';
import { useScenarioPlayer } from './useScenarioPlayer.js';
import { Board } from './Board.js';
import { ChoicePanel } from './ChoicePanel.js';
import { ConsequenceOverlay } from './ConsequenceOverlay.js';
import { DiscardViewer } from './DiscardViewer.js';
import { CardDetail } from './CardDetail.js';
import type { DecisionStep, BoardState } from '@pokedojo/types';

interface ScenarioPlayerProps {
  scenarioSlug: string;
  sessionId: string;
  savedSnapshot: unknown | null;
  onLoadScenario: (slug: string) => Promise<{ step: DecisionStep; boardState: BoardState; opponentBoard: BoardState; opponentHandCount: number }>;
  onSaveProgress: (snapshot: unknown) => Promise<void>;
}

export function ScenarioPlayer(props: ScenarioPlayerProps) {
  const [selectedCard, setSelectedCard] = useState<string | null>(null);

  const {
    state,
    discardViewer,
    selectChoice,
    playConsequence,
    advance,
    inspectDiscard,
    closeDiscardViewer,
  } = useScenarioPlayer({
    scenarioSlug: props.scenarioSlug,
    onLoadScenario: props.onLoadScenario,
    onSaveProgress: props.onSaveProgress,
  });

  const { currentStep, currentChoices, selectedChoice, boardState, opponentBoard, opponentHandCount } = state.context;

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
        playerBoard={boardState}
        opponentBoard={opponentBoard}
        opponentHandCount={opponentHandCount}
        onDiscardInspect={(owner) => inspectDiscard(owner, [...(owner === 'player' ? boardState : opponentBoard).discard])}
        onCardClick={(cardId) => setSelectedCard(cardId)}
      />

      {state.matches('presenting') && (
        <ChoicePanel
          question={currentStep.question}
          contextNarrative={currentStep.contextNarrative}
          choices={currentChoices}
          onSelect={selectChoice}
        />
      )}

      {state.matches('choosing') && selectedChoice && (
        <div className="text-center mt-6">
          <button
            onClick={playConsequence}
            className="px-6 py-3 bg-brand text-white rounded-lg font-medium hover:bg-brand/90 transition-colors"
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

function LoadingView() {
  return (
    <div className="flex items-center justify-center min-h-[400px]">
      <div className="text-content-secondary">Loading scenario...</div>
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
