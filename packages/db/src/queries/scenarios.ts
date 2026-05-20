import { Effect, Context, Layer } from 'effect';
import {
  ScenarioDoc,
  UserProgressDoc,
} from '../scenarios.js';

export class ScenarioNotFoundError {
  readonly _tag = 'ScenarioNotFoundError';
  constructor(readonly slug: string) {}
}

export interface ScenarioQueries {
  readonly loadBySlug: (slug: string) => Effect.Effect<
    ScenarioDoc,
    ScenarioNotFoundError
  >;
  readonly loadByGym: (gymSlug: string) => Effect.Effect<
    (ScenarioDoc & { slug: string })[]
  >;
  readonly saveProgress: (
    sessionId: string,
    scenarioSlug: string,
    snapshot: unknown
  ) => Effect.Effect<void>;
  readonly loadProgress: (
    sessionId: string,
    scenarioSlug: string
  ) => Effect.Effect<UserProgressDoc | null>;
}

export const ScenarioQueries = Context.GenericTag<ScenarioQueries>('@pokedojo/ScenarioQueries');
