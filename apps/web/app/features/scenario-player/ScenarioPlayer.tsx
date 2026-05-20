import { useScenarioPlayer } from './useScenarioPlayer.js';
import { Board } from './Board.js';
import { ChoicePanel } from './ChoicePanel.js';
import { ConsequenceOverlay } from './ConsequenceOverlay.js';
import { DiscardViewer } from './DiscardViewer.js';
import type { BoardState, DecisionStep } from '@pokedojo/types';

interface ScenarioPlayerProps {
  scenarioSlug: string;
  sessionId: string;
  savedSnapshot: unknown | null;
  onLoadScenario: (slug: string) => Promise<{ step: DecisionStep; boardState: BoardState }>;
  onSaveProgress: (snapshot: unknown) => Promise<void>;
}

export function ScenarioPlayer(props: ScenarioPlayerProps) {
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

  const { currentStep, currentChoices, selectedChoice, boardState } = state.context;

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

  const defaultBoard: BoardState = {
    active: '',
    bench: [],
    hand: [],
    discard: [],
    prizes: 6,
    deckCount: 60,
  };

  return (
    <div className="py-6">
      <Board
        playerBoard={boardState}
        opponentBoard={defaultBoard}
        opponentHandCount={3}
        onDiscardInspect={(owner) => inspectDiscard(owner, (owner === 'player' ? boardState : defaultBoard).discard)}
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
