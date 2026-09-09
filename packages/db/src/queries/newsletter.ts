/**
 * Newsletter query service — Effect interface for reading newsletter editions
 * from Firestore.
 */
import { Context, Effect } from 'effect';

import type { FirestoreDecodeError } from '../decode.js';
import type { NewsletterEditionDoc } from '../newsletter-schema.js';
import type { FirestoreConnectionError, FirestorePermissionError, FirestoreUnknownError } from './errors.js';

// --- Errors ---

export type NewsletterFirestoreError =
  | EditionNotFoundError
  | FirestoreConnectionError
  | FirestoreDecodeError
  | FirestorePermissionError
  | FirestoreUnknownError;

// --- Service interface ---

export interface NewsletterQueries {
  readonly getEdition: (id: string) => Effect.Effect<
    NewsletterEditionDoc,
    NewsletterFirestoreError
  >;
  readonly listEditions: () => Effect.Effect<
    readonly NewsletterEditionDoc[],
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
  readonly updateEditionStatus: (
    id: string,
    status: "approved" | "sending" | "sent",
    sentAt?: string,
  ) => Effect.Effect<
    void,
    FirestoreConnectionError | FirestorePermissionError | FirestoreUnknownError
  >;
}

export class EditionNotFoundError {
  readonly _tag = 'EditionNotFoundError';
  constructor(readonly editionId: string) {}
  toString() {
    return `EditionNotFoundError: edition "${this.editionId}" not found`;
  }
}

export const NewsletterQueries = Context.GenericTag<NewsletterQueries>('@pokedojo/NewsletterQueries');
