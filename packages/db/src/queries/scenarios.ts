import { Effect, Context } from 'effect';
import { scenariosTable, userProgressTable } from '../schema/scenarios.js';

export class ScenarioNotFoundError {
  readonly _tag = 'ScenarioNotFoundError';
  constructor(readonly slug: string) {}
}

export interface ScenarioQueries {
  readonly loadBySlug: (slug: string) => Effect.Effect<
    typeof scenariosTable.$inferSelect,
    ScenarioNotFoundError
  >;
  readonly loadByGym: (gymSlug: string) => Effect.Effect<
    (typeof scenariosTable.$inferSelect)[]
  >;
  readonly saveProgress: (
    sessionId: string,
    scenarioSlug: string,
    snapshot: unknown
  ) => Effect.Effect<void>;
  readonly loadProgress: (
    sessionId: string,
    scenarioSlug: string
  ) => Effect.Effect<(typeof userProgressTable.$inferSelect) | null>;
}

export const ScenarioQueries = Context.GenericTag<ScenarioQueries>('@pokedojo/ScenarioQueries');
