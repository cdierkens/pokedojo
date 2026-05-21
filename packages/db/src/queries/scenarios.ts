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

export class FirestoreConnectionError {
  readonly _tag = 'FirestoreConnectionError';
  constructor(
    readonly operation: string,
    readonly cause: Error,
    readonly context?: { project: string; database: string; environment: string },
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
    readonly context?: { project: string; database: string; environment: string },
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
    readonly context?: { project: string; database: string; environment: string },
  ) {}
  toString() {
    const ctx = this.context ? `, project="${this.context.project}", database="${this.context.database}", environment="${this.context.environment}"` : '';
    return `FirestoreUnknownError(operation="${this.operation}"${ctx}): ${this.cause.message}`;
  }
}

export type FirestoreError =
  | ScenarioNotFoundError
  | FirestoreConnectionError
  | FirestorePermissionError
  | FirestoreUnknownError;

const CONNECTION_CODES = ['UNAVAILABLE', 'DEADLINE_EXCEEDED', 'CANCELLED'];
const PERMISSION_CODES = ['PERMISSION_DENIED', 'UNAUTHENTICATED'];

export function classifyFirestoreError(
  operation: string,
  error: unknown,
): FirestoreError {
  const ctx = {
    project: process.env.GOOGLE_CLOUD_PROJECT || "pokemon-496719",
    database: process.env.FIRESTORE_DATABASE_ID || "(default)",
    environment: process.env.POKEDOJO_ENV === 'prod' ? 'prod' : 'dev',
  };

  const err = error instanceof Error ? error : new Error(String(error));
  const code = (err as { code?: number | string }).code;

  if (typeof code === 'number') {
    const codeName = (err as { codeName?: string }).codeName;
    if (codeName && CONNECTION_CODES.includes(codeName)) {
      return new FirestoreConnectionError(operation, err, ctx);
    }
    if (codeName && PERMISSION_CODES.includes(codeName)) {
      return new FirestorePermissionError(operation, err, ctx);
    }
  }

  if (typeof code === 'string') {
    if (CONNECTION_CODES.includes(code)) {
      return new FirestoreConnectionError(operation, err, ctx);
    }
    if (PERMISSION_CODES.includes(code)) {
      return new FirestorePermissionError(operation, err, ctx);
    }
  }

  return new FirestoreUnknownError(operation, err, ctx);
}

export interface ScenarioQueries {
  readonly loadBySlug: (slug: string) => Effect.Effect<
    ScenarioDoc,
    ScenarioNotFoundError | FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly loadByGym: (gymSlug: string) => Effect.Effect<
    (ScenarioDoc & { slug: string })[],
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly saveProgress: (
    sessionId: string,
    scenarioSlug: string,
    snapshot: unknown
  ) => Effect.Effect<
    void,
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly loadProgress: (
    sessionId: string,
    scenarioSlug: string
  ) => Effect.Effect<
    UserProgressDoc | null,
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
}

export const ScenarioQueries = Context.GenericTag<ScenarioQueries>('@pokedojo/ScenarioQueries');
