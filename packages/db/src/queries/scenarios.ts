import { Context, Effect, Schema } from 'effect';

import {
  ScenarioDoc,
  UserProgressDoc,
} from '../schemas.js';

export type FirestoreError =
  | FirestoreInfraError
  | ScenarioNotFoundError;

export type FirestoreInfraError =
  | FirestoreConnectionError
  | FirestorePermissionError
  | FirestoreUnknownError;

export class FirestoreConnectionError {
  readonly _tag = 'FirestoreConnectionError';
  constructor(
    readonly operation: string,
    readonly cause: Error,
    readonly context?: { database: string; environment: string; project: string; },
  ) {}
  toString() {
    const ctx = this.context ? `, project="${this.context.project}", database="${this.context.database}", environment="${this.context.environment}"` : '';
    return `FirestoreConnectionError(operation="${this.operation}"${ctx}): ${this.cause.message}`;
  }
}

export class FirestorePermissionError {
  readonly _tag = 'FirestorePermissionError';
  constructor(
    readonly operation: string,
    readonly cause: Error,
    readonly context?: { database: string; environment: string; project: string; },
  ) {}
  toString() {
    const ctx = this.context ? `, project="${this.context.project}", database="${this.context.database}", environment="${this.context.environment}"` : '';
    return `FirestorePermissionError(operation="${this.operation}"${ctx}): ${this.cause.message}`;
  }
}

export class FirestoreUnknownError {
  readonly _tag = 'FirestoreUnknownError';
  constructor(
    readonly operation: string,
    readonly cause: Error,
    readonly context?: { database: string; environment: string; project: string; },
  ) {}
  toString() {
    const ctx = this.context ? `, project="${this.context.project}", database="${this.context.database}", environment="${this.context.environment}"` : '';
    return `FirestoreUnknownError(operation="${this.operation}"${ctx}): ${this.cause.message}`;
  }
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

const CONNECTION_CODES = ['UNAVAILABLE', 'DEADLINE_EXCEEDED', 'CANCELLED'];
const PERMISSION_CODES = ['PERMISSION_DENIED', 'UNAUTHENTICATED'];

const HasCode = Schema.Struct({ code: Schema.optional(Schema.Union(Schema.Number, Schema.String)) });
const hasCode = Schema.is(HasCode);

const HasCodeName = Schema.Struct({ codeName: Schema.optional(Schema.String) });
const hasCodeName = Schema.is(HasCodeName);

export interface ScenarioQueries {
  readonly loadByGym: (gymSlug: string) => Effect.Effect<
    ScenarioDoc[],
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly loadBySlug: (slug: string) => Effect.Effect<
    ScenarioDoc,
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError | ScenarioNotFoundError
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

export function classifyFirestoreError(
  operation: string,
  error: unknown,
): FirestoreInfraError {
  const ctx = {
    database: process.env.FIRESTORE_DATABASE_ID ?? "(default)",
    environment: process.env.POKEDOJO_ENV === 'prod' ? 'prod' : 'dev',
    project: process.env.GOOGLE_CLOUD_PROJECT ?? "pokemon-496719",
  };

  const err = error instanceof Error ? error : new Error(String(error));

  if (hasCode(err)) {
    const { code } = err;
    if (code !== undefined && typeof code === 'number' && hasCodeName(err)) {
      const { codeName } = err;
      if (codeName && CONNECTION_CODES.includes(codeName)) {
        return new FirestoreConnectionError(operation, err, ctx);
      }
      if (codeName && PERMISSION_CODES.includes(codeName)) {
        return new FirestorePermissionError(operation, err, ctx);
      }
    }

    if (code !== undefined && typeof code === 'string') {
      if (CONNECTION_CODES.includes(code)) {
        return new FirestoreConnectionError(operation, err, ctx);
      }
      if (PERMISSION_CODES.includes(code)) {
        return new FirestorePermissionError(operation, err, ctx);
      }
    }
  }

  return new FirestoreUnknownError(operation, err, ctx);
}

export const ScenarioQueries = Context.GenericTag<ScenarioQueries>('@pokedojo/ScenarioQueries');
