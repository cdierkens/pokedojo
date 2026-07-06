/**
 * Card Repository Interface
 *
 * Abstract interface for card data access. Implementations may use
 * Firestore, in-memory fixtures, or TCGdex API directly.
 */

import { Context, Effect } from "effect";

import type {
  CardNotFoundError,
  CardReference,
  ResolvedCard,
  SetInfo,
  SetNotFoundError,
} from "./types.js";

/** Card repository service interface */
export interface CardRepository {
  /** Get all known sets */
  readonly getAllSets: () => Effect.Effect<readonly SetInfo[], never>;

  /**
   * Return every distinct card name in the standard-legal pool
   * (regulationMark >= "G"), sorted alphabetically. Used by tools that
   * enumerate the card corpus — e.g. the kata auditor.
   */
  readonly getAllStandardCardNames: () => Effect.Effect<readonly string[], never>;

  /** Look up a single card by its canonical reference */
  readonly getCard: (
    ref: CardReference,
  ) => Effect.Effect<ResolvedCard, CardNotFoundError>;

  /** Find all cards with a given name (for reprint checking) */
  readonly getCardsByName: (
    name: string,
  ) => Effect.Effect<readonly ResolvedCard[], never>;

  /** Get set info by TCG Live code */
  readonly getSetByLiveCode: (
    liveCode: string,
  ) => Effect.Effect<SetInfo, SetNotFoundError>;
}

/** Effect Tag for the CardRepository service */
export const CardRepository = Context.GenericTag<CardRepository>(
  "@pokedojo/logic/CardRepository",
);
