/**
 * CardFunctionQueries — read repository for the `card_functions` collection.
 */
import type { CardFunctionEntry, CardFunctions } from "@pokedojo/types";

import { Context, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

export interface CardFunctionQueries {
  /** Reverse lookup: cardIds whose classification includes `fn`. */
  readonly findByFunction: (
    fn: string,
    limit?: number,
  ) => Effect.Effect<readonly string[], FirestoreInfraError>;

  /** Fetch a single card's function classification (null when unclassified). */
  readonly getForCard: (
    cardId: string,
  ) => Effect.Effect<CardFunctions | null, FirestoreInfraError>;

  /** Fetch classifications for many cards; missing cards are omitted from the map. */
  readonly getForCards: (
    cardIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, readonly CardFunctionEntry[]>, FirestoreInfraError>;

  /** Every classification, keyed by cardId. Full collection scan — cache the result. */
  readonly listAll: () => Effect.Effect<ReadonlyMap<string, readonly CardFunctionEntry[]>, FirestoreInfraError>;

  /** Every cardId that has a classification doc (id-only projection; no entries loaded). */
  readonly listClassifiedIds: () => Effect.Effect<ReadonlySet<string>, FirestoreInfraError>;

  /** Return every classified doc that has at least one entry below `threshold` confidence. */
  readonly listLowConfidence: (
    threshold: number,
    limit?: number,
  ) => Effect.Effect<readonly CardFunctions[], FirestoreInfraError>;
}

export const CardFunctionQueries = Context.GenericTag<CardFunctionQueries>(
  "@pokedojo/CardFunctionQueries",
);
