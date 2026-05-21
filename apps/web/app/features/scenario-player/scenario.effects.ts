import type { BoardState, DecisionStep } from '@pokedojo/types';

import { ScenarioQueries } from '@pokedojo/db';
import { DecisionScenarioSchema } from '@pokedojo/types';
import { Effect, Schema } from 'effect';
import { createActor, type SnapshotFrom } from 'xstate';

import { scenarioMachine } from './scenario-machine.js';

export class LoadScenarioError {
  readonly _tag = 'LoadScenarioError';
  constructor(readonly reason: unknown) {}
}

export const loadScenario = (slug: string) =>
  Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    const scenario = yield* queries.loadBySlug(slug);
    return { machine: scenarioMachine, scenario };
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

export const restoreActor = (savedSnapshot: null | SnapshotFrom<typeof scenarioMachine>) => {
  const actor = createActor(scenarioMachine, {
    snapshot: savedSnapshot ?? undefined,
  });
  actor.start();
  return actor;
};

export const extractFirstStep = (definition: Record<string, unknown>): { boardState: BoardState; step: DecisionStep; } => {
  const decoded = Schema.decodeUnknownSync(DecisionScenarioSchema)(definition);
  const firstStep = decoded.steps[0];
  return { boardState: firstStep.boardState, step: firstStep };
};
