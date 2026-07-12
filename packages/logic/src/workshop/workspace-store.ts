import type { Deck, SavedGame } from "@pokedojo/types";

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

export interface WorkspaceStoreService {
  readonly deleteDeck: (id: string) => Effect.Effect<void, WorkspaceStoreError>;
  readonly deleteSavedGame: (id: string) => Effect.Effect<void, WorkspaceStoreError>;
  readonly getDeck: (
    id: string,
  ) => Effect.Effect<Option.Option<Deck>, WorkspaceStoreError>;
  readonly getSavedGame: (
    id: string,
  ) => Effect.Effect<Option.Option<SavedGame>, WorkspaceStoreError>;
  readonly listDecks: Effect.Effect<readonly Deck[], WorkspaceStoreError>;
  readonly listGamesForDeck: (
    deckId: string,
  ) => Effect.Effect<readonly SavedGame[], WorkspaceStoreError>;
  readonly saveDeck: (deck: Deck) => Effect.Effect<void, WorkspaceStoreError>;
  readonly saveSavedGame: (game: SavedGame) => Effect.Effect<void, WorkspaceStoreError>;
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
