import { useEffect, useState, useCallback } from 'react';
import { useActor } from '@xstate/react';
import { scenarioMachine } from './scenario-machine.js';
import type { BoardState, DecisionStep, DecisionChoice } from '@pokedojo/types';

interface UseScenarioPlayerOptions {
  scenarioSlug: string;
  onLoadScenario: (slug: string) => Promise<{ step: DecisionStep; boardState: BoardState }>;
  onSaveProgress: (snapshot: unknown) => Promise<void>;
}

export function useScenarioPlayer({ scenarioSlug, onLoadScenario, onSaveProgress }: UseScenarioPlayerOptions) {
  const [state, send] = useActor(scenarioMachine);
  const [discardViewer, setDiscardViewer] = useState<{ owner: 'player' | 'opponent'; cards: string[] } | null>(null);

  useEffect(() => {
    send({ type: 'LOAD_SCENARIO', scenarioSlug });
  }, [scenarioSlug, send]);

  useEffect(() => {
    const snapshot = { value: state.value, context: state.context };
    onSaveProgress(snapshot).catch(() => {});
  }, [state.value, onSaveProgress, state.context]);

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

  const selectChoice = useCallback((choice: DecisionChoice) => {
    send({ type: 'SELECT_CHOICE', choice });
  }, [send]);

  const playConsequence = useCallback(() => {
    send({ type: 'PLAY_CONSEQUENCE' });
  }, [send]);

  const advance = useCallback(() => {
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
  }, [state.context.selectedChoice, state.context.currentStep, send]);

  const inspectDiscard = useCallback((owner: 'player' | 'opponent', cards: string[]) => {
    setDiscardViewer({ owner, cards });
  }, []);

  const closeDiscardViewer = useCallback(() => {
    setDiscardViewer(null);
  }, []);

  return {
    state,
    send,
    discardViewer,
    selectChoice,
    playConsequence,
    advance,
    inspectDiscard,
    closeDiscardViewer,
  };
}
