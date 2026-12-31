/**
 * Release notes query service — Effect interface for reading and writing
 * release notes in Firestore.
 */
import { Context, Data, Effect } from 'effect';

import type { FirestoreDecodeError } from '../decode.js';
import type { ReleaseNoteDoc } from '../release-notes-schema.js';
import type { FirestoreConnectionError, FirestorePermissionError, FirestoreUnknownError } from './errors.js';

// --- Errors ---

export type ReleaseNotesListError =
  | FirestoreConnectionError
  | FirestorePermissionError
  | FirestoreUnknownError;

export type ReleaseNotesPublishError =
  | FirestoreDecodeError
  | ReleaseNoteNotFoundError
  | ReleaseNotePublishConflictError
  | ReleaseNotesListError;

export interface ReleaseNotesQueries {
  readonly getNote: (tag: string) => Effect.Effect<ReleaseNoteDoc, ReleaseNotesReadError>;
  readonly listNotes: () => Effect.Effect<readonly ReleaseNoteDoc[], ReleaseNotesListError>;
  readonly publishNote: (
    tag: string,
    publishedAt: string,
  ) => Effect.Effect<void, ReleaseNotesPublishError>;
  readonly saveDraft: (doc: ReleaseNoteDoc) => Effect.Effect<void, ReleaseNotesWriteError>;
}

export type ReleaseNotesReadError =
  | FirestoreConnectionError
  | FirestoreDecodeError
  | FirestorePermissionError
  | FirestoreUnknownError
  | ReleaseNoteNotFoundError;

export type ReleaseNotesWriteError =
  | ReleaseNoteAlreadyPublishedError
  | ReleaseNotesListError;

export class ReleaseNoteAlreadyPublishedError extends Data.TaggedError("ReleaseNoteAlreadyPublishedError")<{
  readonly tag: string;
}> {
  constructor(tag: string) {
    super({ tag });
  }
  toString() {
    return `Release note "${this.tag}" is already published.`;
  }
}

export class ReleaseNoteNotFoundError extends Data.TaggedError("ReleaseNoteNotFoundError")<{
  readonly tag: string;
}> {
  constructor(tag: string) {
    super({ tag });
  }
  toString() {
    return `ReleaseNoteNotFoundError: release note "${this.tag}" not found`;
  }
}

export class ReleaseNotePublishConflictError extends Data.TaggedError("ReleaseNotePublishConflictError")<{
  readonly message: string;
  readonly tag: string;
}> {
  toString() {
    return this.message;
  }
}

export const ReleaseNotesQueries = Context.GenericTag<ReleaseNotesQueries>("@pokedojo/ReleaseNotesQueries");
