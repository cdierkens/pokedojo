import type { ActionEvent, ActionStep, ProReplayScenario, ReplayBoardState } from "@pokedojo/types";

import { useActor } from "@xstate/react";
import { useCallback, useMemo } from "react";

import { proReplayMachine } from "./pro-replay-machine.js";

export interface UseProReplayPlayerReturn {
  currentStep: ActionStep | null;
  dismissExplanation: () => void;
  loadScenario: (scenario: ProReplayScenario) => void;
  opponentBoard: ReplayBoardState | null;
  playerAction: (action: ActionEvent) => void;
  playerBoard: ReplayBoardState | null;
  scenario: ProReplayScenario | null;
  score: { correct: number; incorrect: number };
  state: string;
}

export function useProReplayPlayer(): UseProReplayPlayerReturn {
  const [snapshot, send] = useActor(proReplayMachine);

  const loadScenario = useCallback(
    (scenario: ProReplayScenario) => {
      send({ scenario, type: "LOAD_SCENARIO" });
    },
    [send],
  );

  const playerAction = useCallback(
    (action: ActionEvent) => {
      send({ action, type: "PLAYER_ACTION" });
    },
    [send],
  );

  const dismissExplanation = useCallback(() => {
    send({ type: "DISMISS_EXPLANATION" });
  }, [send]);

  const currentStep = useMemo(() => {
    const { currentActionIndex, visibleActions } = snapshot.context;
    return visibleActions[currentActionIndex] ?? null;
  }, [snapshot.context]);

  return {
    currentStep,
    dismissExplanation,
    loadScenario,
    opponentBoard: snapshot.context.opponentBoard,
    playerAction,
    playerBoard: snapshot.context.playerBoard,
    scenario: snapshot.context.scenario,
    score: snapshot.context.score,
    state: String(snapshot.value),
  };
}
