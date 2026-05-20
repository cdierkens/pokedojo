import { useEffect, useState } from 'react';
import { useActor } from '@xstate/react';
import { Board } from './Board.js';
import { ChoicePanel } from './ChoicePanel.js';
import { ConsequenceOverlay } from './ConsequenceOverlay.js';
import { DiscardViewer } from './DiscardViewer.js';
import { scenarioMachine } from './scenario-machine.js';
import type { BoardState, DecisionStep, DecisionChoice } from '@pokedojo/types';

interface ScenarioPlayerProps {
  scenarioSlug: string;
  sessionId: string;
  savedSnapshot: unknown | null;
  onLoadScenario: (slug: string) => Promise<{ step: DecisionStep; boardState: BoardState }>;
  onSaveProgress: (snapshot: unknown) => Promise<void>;
}

export function ScenarioPlayer({ scenarioSlug, sessionId, savedSnapshot, onLoadScenario, onSaveProgress }: ScenarioPlayerProps) {
  const [actor] = useState(() => {
    const a = scenarioMachine.provide({
      snapshot: savedSnapshot ?? undefined,
    });
    a.start();
    return a;
  });

  const [state, send] = useActor(actor);
  const [discardViewer, setDiscardViewer] = useState<{ owner: 'player' | 'opponent'; cards: string[] } | null>(null);

  useEffect(() => {
    send({ type: 'LOAD_SCENARIO', scenarioSlug });
  }, [scenarioSlug, send]);

  useEffect(() => {
    const snapshot = actor.getPersistedSnapshot();
    onSaveProgress(snapshot).catch(() => {});
  }, [state.value, onSaveProgress, actor]);

  useEffect(() => {
    if (state.matches('loading')) {
      onLoadScenario(scenarioSlug)
        .then(({ step, boardState }) => {
          send({ type: 'SCENARIO_LOADED', step, boardState });
        })
        .catch(err => {
          send({ type: 'SET_ERROR', error: String(err) });
        });
    }
  }, [state.matches('loading'), scenarioSlug, onLoadScenario, send]);

  const handleSelectChoice = (choice: DecisionChoice) => {
    send({ type: 'SELECT_CHOICE', choice });
  };

  const handlePlayConsequence = () => {
    send({ type: 'PLAY_CONSEQUENCE' });
  };

  const handleAdvance = () => {
    const selected = state.context.selectedChoice;
    const nextStepId = selected?.nextStepId ?? null;
    const nextStep = nextStepId
      ? { ...state.context.currentStep!, id: nextStepId } as DecisionStep
      : null;
    send({
      type: 'ADVANCE_STEP',
      step: nextStep,
      boardState: null,
    });
  };

  if (state.matches('idle') || state.matches('loading')) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-content-secondary">Loading scenario...</div>
      </div>
    );
  }

  if (state.matches('error')) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-status-caution">Error loading scenario</div>
      </div>
    );
  }

  if (state.matches('complete')) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-content-primary mb-2">Scenario Complete!</h2>
          <p className="text-content-secondary">Great decision-making.</p>
        </div>
      </div>
    );
  }

  const { currentStep, currentChoices, selectedChoice, boardState } = state.context;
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
        onDiscardInspect={(owner) => setDiscardViewer({ owner, cards: (owner === 'player' ? boardState : defaultBoard).discard })}
      />

      {state.matches('presenting') && (
        <ChoicePanel
          question={currentStep.question}
          contextNarrative={currentStep.contextNarrative}
          choices={currentChoices}
          onSelect={handleSelectChoice}
        />
      )}

      {state.matches('choosing') && selectedChoice && (
        <div className="text-center mt-6">
          <button
            onClick={handlePlayConsequence}
            className="px-6 py-3 bg-brand text-white rounded-lg font-medium hover:bg-brand/90 transition-colors"
          >
            See what happens
          </button>
        </div>
      )}

      {state.matches('consequence') && selectedChoice && (
        <ConsequenceOverlay choice={selectedChoice} onContinue={handleAdvance} />
      )}

      {discardViewer && (
        <DiscardViewer
          cardIds={discardViewer.cards}
          onClose={() => setDiscardViewer(null)}
        />
      )}
    </div>
  );
}
