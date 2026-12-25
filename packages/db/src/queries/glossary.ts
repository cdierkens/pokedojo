import type { GlossaryConfidence, GlossaryDoc } from "@pokedojo/types";

import { Context, Effect } from "effect";

import type { FirestoreDecodeError } from "../decode.js";

import {
  FirestoreConnectionError,
  FirestorePermissionError,
  FirestoreUnknownError,
} from "./errors.js";

// --- Errors ---

export interface GlossaryDocumentSummary {
  readonly confidence?: GlossaryDoc["confidence"];
  readonly id: string;
}

export type GlossaryMetadataPatch = Pick<
  GlossaryDoc,
  "createdAt" | "frequency" | "lastRefinedAt" | "sourceRefs" | "usageContexts"
>;

export interface GlossaryMetadataPatchEntry {
  readonly id: string;
  readonly metadata: GlossaryMetadataPatch;
}

export interface GlossaryQueries {
  readonly batchUpsert: (terms: GlossaryDoc[]) => Effect.Effect<number, GlossaryWriteError>;

  readonly deleteMany: (ids: readonly string[]) => Effect.Effect<number, GlossaryWriteError>;

  readonly getById: (id: string) => Effect.Effect<GlossaryDoc, FirestoreDecodeError | GlossaryNotFoundError | GlossaryQueryError>;

  readonly list: (opts?: ListOptions) => Effect.Effect<GlossaryDoc[], GlossaryQueryError>;

  readonly listSummaries: () => Effect.Effect<GlossaryDocumentSummary[], GlossaryQueryError>;

  readonly patchMetadataMany: (entries: readonly GlossaryMetadataPatchEntry[]) => Effect.Effect<number, GlossaryWriteError>;

  readonly search: (query: string, opts?: SearchOptions) => Effect.Effect<GlossaryDoc[], GlossaryQueryError>;

  readonly upsert: (term: GlossaryDoc) => Effect.Effect<void, GlossaryWriteError>;
}

export type GlossaryQueryError =
  | FirestoreConnectionError
  | FirestorePermissionError
  | FirestoreUnknownError;

export type GlossaryWriteError =
  | FirestoreConnectionError
  | FirestorePermissionError
  | FirestoreUnknownError;

// --- Service Interface ---

export interface ListOptions {
  readonly category?: string;
  readonly limit?: number;
  readonly minConfidence?: GlossaryConfidence;
}

export interface SearchOptions {
  readonly minConfidence?: GlossaryConfidence;
}

export class GlossaryNotFoundError {
  readonly _tag = "GlossaryNotFoundError";
  constructor(readonly id: string) {}
  toString() {
    return `GlossaryNotFoundError(id="${this.id}")`;
  }
}

export const GlossaryQueries = Context.GenericTag<GlossaryQueries>("@pokedojo/GlossaryQueries");
