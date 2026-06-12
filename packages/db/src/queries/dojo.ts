import { Context, Effect } from 'effect';

import type { FirestoreInfraError } from './errors.js';

import type { Belt, Kata, UserBeltProgress } from '@pokedojo/types';

import {
  classifyFirestoreError,
  FirestoreConnectionError,
  FirestorePermissionError,
  FirestoreUnknownError,
} from './errors.js';

export type DojoQueryError = FirestoreInfraError | KataNotFoundError | BeltNotFoundError;

export {
  classifyFirestoreError,
  FirestoreConnectionError,
  FirestorePermissionError,
  FirestoreUnknownError,
};
export type { FirestoreInfraError };

export class KataNotFoundError {
  readonly _tag = 'KataNotFoundError';
  constructor(readonly slug: string) {}
}

export class BeltNotFoundError {
  readonly _tag = 'BeltNotFoundError';
  constructor(readonly slug: string) {}
}

export interface DojoQueries {
  readonly loadBelt: (slug: string) => Effect.Effect<
    Belt,
    BeltNotFoundError | FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly loadBelts: () => Effect.Effect<
    Belt[],
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly loadKata: (slug: string) => Effect.Effect<
    Kata,
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError | KataNotFoundError
  >;
  readonly loadKatasByBelt: (beltSlug: string) => Effect.Effect<
    Kata[],
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly loadProgress: (sessionId: string, beltSlug: string) => Effect.Effect<
    null | UserBeltProgress,
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly saveProgress: (
    sessionId: string,
    beltSlug: string,
    progress: UserBeltProgress,
  ) => Effect.Effect<
    void,
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
}

export const DojoQueries = Context.GenericTag<DojoQueries>('@pokedojo/DojoQueries');
