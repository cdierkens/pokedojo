/**
 * Card Repository Interface
 *
 * Abstract interface for card data access. Implementations may use
 * Firestore, in-memory fixtures, or TCGdex API directly.
 *
 * Failure policy (STRICT): infrastructure failures (network, permission,
 * decode) surface as `RepositoryError`. Repositories NEVER silently return
 * empty results on failure — callers must decide how to handle infra errors
 * at their boundary.
 */

import { Context, Data, Effect } from "effect";

import type {
  AmbiguousLiveCodeError,
  CardNotFoundError,
  CardReference,
  ResolvedCard,
  SetInfo,
  SetNotFoundError,
} from "./types.js";

/** Card repository service interface */
export interface CardRepository {
  /** Get all known sets */
  readonly getAllSets: () => Effect.Effect<readonly SetInfo[], RepositoryError>;

  /**
   * Return every distinct card name in the standard-legal pool
   * (regulationMark >= "H"), sorted alphabetically. Used by tools that
   * enumerate the card corpus — e.g. the kata auditor.
   */
  readonly getAllStandardCardNames: () => Effect.Effect<readonly string[], RepositoryError>;

  /** Look up a single card by its canonical reference */
  readonly getCard: (
    ref: CardReference,
  ) => Effect.Effect<ResolvedCard, AmbiguousLiveCodeError | CardNotFoundError | RepositoryError>;

  /** Find all cards with a given name (for reprint checking) */
  readonly getCardsByName: (
    name: string,
  ) => Effect.Effect<readonly ResolvedCard[], RepositoryError>;

  /** Get set info by TCG Live code */
  readonly getSetByLiveCode: (
    liveCode: string,
  ) => Effect.Effect<SetInfo, AmbiguousLiveCodeError | RepositoryError | SetNotFoundError>;

  /**
   * Find only Standard-legal (regulationMark >= "H") prints of a card.
   * Used by disambiguation tools that need to score current-format prints
   * against kata explanation text.
   */
  readonly getStandardPrintsByName: (
    name: string,
  ) => Effect.Effect<readonly ResolvedCard[], RepositoryError>;
}

/** Infrastructure-level failure when talking to the backing store. */
export class RepositoryError extends Data.TaggedError("RepositoryError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly operation: string;
}> {}

/** Effect Tag for the CardRepository service */
export const CardRepository = Context.GenericTag<CardRepository>(
  "@pokedojo/logic/CardRepository",
);
