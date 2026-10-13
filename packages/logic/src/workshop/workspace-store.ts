import type { Deck, DeckVersion, Game } from "@pokedojo/types";

import { Context, Data, type Effect, type Option } from "effect";

/**
 * Effect service tag for the workshop's local-first persistence layer.
 *
 * Implementations live outside `packages/logic` (this package is pure
 * per the AGENTS.md conventions). The web app provides an IndexedDB
 * Layer; tests can provide an in-memory Layer.
 *
 * All operations return Effects with explicit `WorkspaceStoreError`
 * failures. Reads that address a specific id return `Option<T>` so
 * "not found" is not conflated with a failure.
 */

/** `undecodable`: Game docs dropped because they failed to decode. */
export interface WorkspaceGameListing {
  readonly games: readonly Game[];
  readonly undecodable: number;
}

export interface WorkspaceStoreService {
  readonly deleteDeck: (id: string) => Effect.Effect<void, WorkspaceStoreError>;
  readonly deleteDeckVersion: (id: string) => Effect.Effect<void, WorkspaceStoreError>;
  readonly deleteGame: (id: string) => Effect.Effect<void, WorkspaceStoreError>;
  readonly getDeck: (
    id: string,
  ) => Effect.Effect<Option.Option<Deck>, WorkspaceStoreError>;
  readonly getDeckVersion: (
    id: string,
  ) => Effect.Effect<Option.Option<DeckVersion>, WorkspaceStoreError>;
  readonly getGame: (
    id: string,
  ) => Effect.Effect<Option.Option<Game>, WorkspaceStoreError>;
  readonly listDecks: Effect.Effect<readonly Deck[], WorkspaceStoreError>;
  /** Every Game in the workspace, newest first, including ones whose deck is gone. */
  readonly listGames: Effect.Effect<WorkspaceGameListing, WorkspaceStoreError>;
  readonly listGamesForDeck: (
    deckId: string,
  ) => Effect.Effect<readonly Game[], WorkspaceStoreError>;
  readonly listVersionsForDeck: (
    deckId: string,
  ) => Effect.Effect<readonly DeckVersion[], WorkspaceStoreError>;
  readonly saveDeck: (deck: Deck) => Effect.Effect<void, WorkspaceStoreError>;
  readonly saveDeckVersion: (
    version: DeckVersion,
  ) => Effect.Effect<void, WorkspaceStoreError>;
  readonly saveGame: (game: Game) => Effect.Effect<void, WorkspaceStoreError>;
}

export class WorkspaceStore extends Context.Tag("WorkspaceStore")<
  WorkspaceStore,
  WorkspaceStoreService
>() {}

export class WorkspaceStoreError extends Data.TaggedError(
  "WorkspaceStoreError",
)<{
  readonly cause?: unknown;
  readonly message: string;
}> {}
