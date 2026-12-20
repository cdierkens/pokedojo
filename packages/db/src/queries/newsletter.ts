/**
 * Newsletter query service — Effect interface for reading newsletter editions
 * from Firestore.
 */
import { Context, Data, Effect } from 'effect';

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

export type NewsletterListError =
  | FirestoreConnectionError
  | FirestorePermissionError
  | FirestoreUnknownError;

export type NewsletterPublishError = EditionPublishConflictError | NewsletterFirestoreError;

export interface NewsletterQueries {
  readonly getEdition: (id: string) => Effect.Effect<
    NewsletterEditionDoc,
    NewsletterFirestoreError
  >;
  readonly listEditions: () => Effect.Effect<
    readonly NewsletterEditionDoc[],
    NewsletterListError
  >;
  readonly publishEdition: (
    id: string,
    publishedAt: string,
  ) => Effect.Effect<void, NewsletterPublishError>;
  readonly setPublishedAt: (
    id: string,
    publishedAt: string,
  ) => Effect.Effect<void, NewsletterListError>;
  readonly transitionEditionStatus: (
    id: string,
    expectedStatus: NewsletterStatus,
    nextStatus: "approved" | "sending" | "sent",
    sentAt?: string,
  ) => Effect.Effect<void, NewsletterTransitionError>;
  readonly updateEditionStatus: (
    id: string,
    status: "approved" | "sending" | "sent",
    sentAt?: string,
  ) => Effect.Effect<void, NewsletterListError>;
}

export type NewsletterStatus = NewsletterEditionDoc["status"];

export type NewsletterTransitionError = EditionStatusConflictError | NewsletterListError;

export class EditionNotFoundError {
  readonly _tag = 'EditionNotFoundError';
  constructor(readonly editionId: string) {}
  toString() {
    return `EditionNotFoundError: edition "${this.editionId}" not found`;
  }
}

// --- Service interface ---

export class EditionPublishConflictError extends Data.TaggedError('EditionPublishConflictError')<{
  readonly editionId: string;
  readonly message: string;
}> {
  toString() {
    return this.message;
  }
}

export class EditionStatusConflictError extends Data.TaggedError("EditionStatusConflictError")<{
  readonly actualStatus: string;
  readonly editionId: string;
  readonly expectedStatus: NewsletterStatus;
}> {
  toString() {
    return `Edition "${this.editionId}" is not in expected status "${this.expectedStatus}" (current: "${this.actualStatus}").`;
  }
}

export const NewsletterQueries = Context.GenericTag<NewsletterQueries>('@pokedojo/NewsletterQueries');
