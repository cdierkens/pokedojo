import type { Belt, Kata, UserBeltProgress } from '@pokedojo/types';

import { Context, Effect } from 'effect';

import type { FirestoreDecodeError } from '../decode.js';
import type { FirestoreInfraError } from './errors.js';

import {
  classifyFirestoreError,
  FirestoreConnectionError,
  FirestorePermissionError,
  FirestoreUnknownError,
} from './errors.js';

export interface DojoQueries {
  readonly loadBelt: (slug: string) => Effect.Effect<
    Belt,
    BeltNotFoundError | FirestoreConnectionError | FirestoreDecodeError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly loadBelts: () => Effect.Effect<
    readonly Belt[],
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly loadKata: (slug: string) => Effect.Effect<
    Kata,
    FirestoreConnectionError | FirestoreDecodeError | FirestorePermissionError | FirestoreUnknownError | KataNotFoundError
  >;
  readonly loadKatasByBelt: (beltSlug: string) => Effect.Effect<
    readonly Kata[],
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

export {
  classifyFirestoreError,
  FirestoreConnectionError,
  FirestorePermissionError,
  FirestoreUnknownError,
};
export type { FirestoreInfraError };

export type DojoQueryError = BeltNotFoundError | FirestoreInfraError | KataNotFoundError;

export class BeltNotFoundError {
  readonly _tag = 'BeltNotFoundError';
  constructor(readonly slug: string) {}
}

export class KataNotFoundError {
  readonly _tag = 'KataNotFoundError';
  constructor(readonly slug: string) {}
}

export const DojoQueries = Context.GenericTag<DojoQueries>('@pokedojo/DojoQueries');
