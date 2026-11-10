import { Context, Effect } from "effect";

import type { FirestoreDecodeError } from "../decode.js";
import type { FirestoreInfraError } from "./errors.js";

/**
 * Full-fidelity reads of the `sets` collection. Unlike CardRepository.getAllSets
 * this fails loudly on a malformed document — the catalog must list every set.
 */
export interface SetCatalogQueries {
  readonly listAll: () => Effect.Effect<readonly SetDoc[], SetCatalogQueryError>;
}

export type SetCatalogQueryError = FirestoreDecodeError | FirestoreInfraError;

/** A decoded Firestore `sets` document, as written by the card normalizer. */
export interface SetDoc {
  readonly cardCount: number;
  readonly era: string;
  /** Firestore document id — the key to delete when a set is retired. */
  readonly id: string;
  readonly liveCode: string;
  readonly name: string;
  readonly paddingWidth: number;
  readonly releaseDate: null | string;
  readonly tcgdexId: string;
}

export const SetCatalogQueries = Context.GenericTag<SetCatalogQueries>("@pokedojo/SetCatalogQueries");
