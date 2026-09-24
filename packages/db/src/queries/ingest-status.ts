import type { SourceStatus } from "@pokedojo/types";

import { Context, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

/**
 * IngestStatusQueries — read-side view of pipeline health for app paths.
 *
 * The web app must not depend on `@pokedojo/ingest-framework`; this service
 * exposes the same per-source health read over the shared Firestore run
 * collections through `@pokedojo/db`.
 */
export interface IngestStatusQueries {
  readonly listSourceStatus: () => Effect.Effect<readonly SourceStatus[], FirestoreInfraError>;
}

export const IngestStatusQueries = Context.GenericTag<IngestStatusQueries>(
  "@pokedojo/IngestStatusQueries",
);

export type IngestStatusError = FirestoreInfraError;