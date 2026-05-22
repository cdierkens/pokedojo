import type { BoardState, DecisionChoice, DecisionStep } from '@pokedojo/types';

import { useActor } from '@xstate/react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { scenarioMachine } from './scenario-machine.js';

interface UseScenarioPlayerOptions {
  onLoadScenario: (slug: string) => Promise<{ boardState: BoardState; opponentBoard: BoardState; opponentHandCount: number; step: DecisionStep; steps?: DecisionStep[] }>;
  onSaveProgress: (snapshot: unknown) => Promise<void>;
  scenarioSlug: string;
}

export function useScenarioPlayer({ onLoadScenario, onSaveProgress, scenarioSlug }: UseScenarioPlayerOptions) {
  const [state, send] = useActor(scenarioMachine);
  const [discardViewer, setDiscardViewer] = useState<null | { cards: string[]; owner: 'opponent' | 'player'; }>(null);
  const allSteps = useRef<DecisionStep[]>([]);

  useEffect(() => {
    send({ scenarioSlug, type: 'LOAD_SCENARIO' });
  }, [scenarioSlug, send]);

  useEffect(() => {
    const snapshot = { context: state.context, value: state.value };
    onSaveProgress(snapshot).catch(() => {});
  }, [state.value, onSaveProgress, state.context]);

  useEffect(() => {
    if (state.value === 'loading') {
      onLoadScenario(scenarioSlug)
        .then(({ boardState, opponentBoard, opponentHandCount, step, steps }) => {
          if (steps) allSteps.current = steps;
          send({ boardState, opponentBoard, opponentHandCount, step, type: 'SCENARIO_LOADED' });
        })
        .catch(err => {
          send({ error: String(err), type: 'SET_ERROR' });
        });
    }
  }, [state.value, scenarioSlug, onLoadScenario, send]);

  const selectChoice = useCallback((choice: DecisionChoice) => {
    send({ choice, type: 'SELECT_CHOICE' });
  }, [send]);

  const playConsequence = useCallback(() => {
    send({ type: 'PLAY_CONSEQUENCE' });
  }, [send]);

  const advance = useCallback(() => {
    const selected = state.context.selectedChoice;
    const nextStepId = selected?.nextStepId ?? null;
    const nextStep = nextStepId
      ? allSteps.current.find(s => s.id === nextStepId) ?? null
      : null;
    send({
      boardState: nextStep ? nextStep.boardState : null,
      opponentBoard: nextStep ? nextStep.opponentBoard : null,
      opponentHandCount: nextStep ? (nextStep.opponentHandCount ?? null) : null,
      step: nextStep,
      type: 'ADVANCE_STEP',
    });
  }, [state.context.selectedChoice, send]);

  const inspectDiscard = useCallback((owner: 'opponent' | 'player', cards: string[]) => {
    setDiscardViewer({ cards, owner });
  }, []);

  const closeDiscardViewer = useCallback(() => {
    setDiscardViewer(null);
  }, []);

  return {
    advance,
    closeDiscardViewer,
    discardViewer,
    inspectDiscard,
    playConsequence,
    selectChoice,
    send,
    state,
  };
}
