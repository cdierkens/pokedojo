import { Effect } from 'effect';
import { createActor, type SnapshotFrom } from 'xstate';
import { scenarioMachine } from './scenario-machine.js';
import { ScenarioQueries } from '@pokedojo/db';
import type { BoardState, DecisionStep } from '@pokedojo/types';

export class LoadScenarioError {
  readonly _tag = 'LoadScenarioError';
  constructor(readonly reason: unknown) {}
}

export const loadScenario = (slug: string) =>
  Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    const scenario = yield* queries.loadBySlug(slug);
    return { scenario, machine: scenarioMachine };
  }).pipe(Effect.mapError(e => new LoadScenarioError(e)));

export const saveProgress = (sessionId: string, scenarioSlug: string, snapshot: unknown) =>
  Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    yield* queries.saveProgress(sessionId, scenarioSlug, snapshot);
  });

export const loadSavedProgress = (sessionId: string, scenarioSlug: string) =>
  Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    return yield* queries.loadProgress(sessionId, scenarioSlug);
  });

export const restoreActor = (savedSnapshot: SnapshotFrom<typeof scenarioMachine> | null) => {
  const actor = createActor(scenarioMachine, {
    snapshot: savedSnapshot ?? undefined,
  });
  actor.start();
  return actor;
};

export const extractFirstStep = (definition: Record<string, unknown>): { step: DecisionStep; boardState: BoardState } => {
  const def = definition as { steps: DecisionStep[] };
  const firstStep = def.steps[0];
  return { step: firstStep, boardState: firstStep.boardState };
};
