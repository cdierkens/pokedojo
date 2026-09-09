import { Context, Effect } from 'effect';

import type { FirestoreDecodeError } from '../decode.js';
import type { FirestoreInfraError } from './errors.js';

import {
  ScenarioDoc,
  UserProgressDoc,
} from '../schemas.js';
import {
  classifyFirestoreError,
  FirestoreConnectionError,
  FirestorePermissionError,
  FirestoreUnknownError,
} from './errors.js';

export type FirestoreError =
  | FirestoreInfraError
  | ScenarioNotFoundError;

export {
  classifyFirestoreError,
  FirestoreConnectionError,
  FirestorePermissionError,
  FirestoreUnknownError,
};
export type { FirestoreInfraError };

export interface ScenarioQueries {
  readonly loadByGym: (gymSlug: string) => Effect.Effect<
    readonly ScenarioDoc[],
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly loadBySlug: (slug: string) => Effect.Effect<
    ScenarioDoc,
    FirestoreConnectionError | FirestoreDecodeError | FirestorePermissionError | FirestoreUnknownError | ScenarioNotFoundError
  >;
  readonly loadProgress: (
    sessionId: string,
    scenarioSlug: string,
  ) => Effect.Effect<
    null | UserProgressDoc,
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly loadRawBySlug: (slug: string) => Effect.Effect<
    Record<string, unknown>,
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError | ScenarioNotFoundError
  >;
  readonly saveProgress: (
    sessionId: string,
    scenarioSlug: string,
    snapshot: unknown,
  ) => Effect.Effect<
    void,
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
}

export class ScenarioNotFoundError {
  readonly _tag = 'ScenarioNotFoundError';
  constructor(
    readonly slug: string,
    readonly context?: { database: string; environment: string; project: string; },
  ) {}
  toString() {
    return this.context
      ? `ScenarioNotFoundError(slug="${this.slug}", project="${this.context.project}", database="${this.context.database}", environment="${this.context.environment}")`
      : `ScenarioNotFoundError(slug="${this.slug}")`;
  }
}

export const ScenarioQueries = Context.GenericTag<ScenarioQueries>('@pokedojo/ScenarioQueries');
