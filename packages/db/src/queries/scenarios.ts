import { Effect, Context } from 'effect';
import {
  ScenarioDoc,
  UserProgressDoc,
} from '../scenarios.js';

export class ScenarioNotFoundError {
  readonly _tag = 'ScenarioNotFoundError';
  constructor(
    readonly slug: string,
    readonly context?: { project: string; database: string; environment: string },
  ) {}
  toString() {
    return this.context
      ? `ScenarioNotFoundError(slug="${this.slug}", project="${this.context.project}", database="${this.context.database}", environment="${this.context.environment}")`
      : `ScenarioNotFoundError(slug="${this.slug}")`;
  }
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
