import type { Deck, SavedGame } from "@pokedojo/types";

import { Effect, Layer, Option, Ref } from "effect";

import type { WorkspaceStoreService } from "./workspace-store.js";

import { WorkspaceStore } from "./workspace-store.js";

/**
 * Pure in-memory `WorkspaceStore` Layer. Useful for tests and for
 * server-side loaders (where IndexedDB isn't available) that need a
 * no-op default until the client hydrates.
 */
export const InMemoryWorkspaceStoreLayer = Layer.effect(
  WorkspaceStore,
  Effect.gen(function* () {
    const decksRef = yield* Ref.make(new Map<string, Deck>());
    const gamesRef = yield* Ref.make(new Map<string, SavedGame>());

    const service: WorkspaceStoreService = {
      deleteDeck: (id) =>
        Ref.update(decksRef, (m) => {
          const next = new Map(m);
          next.delete(id);
          return next;
        }),

      deleteSavedGame: (id) =>
        Ref.update(gamesRef, (m) => {
          const next = new Map(m);
          next.delete(id);
          return next;
        }),

      getDeck: (id) =>
        Ref.get(decksRef).pipe(
          Effect.map((m) => Option.fromNullable(m.get(id))),
        ),

      getSavedGame: (id) =>
        Ref.get(gamesRef).pipe(
          Effect.map((m) => Option.fromNullable(m.get(id))),
        ),

      listDecks: Ref.get(decksRef).pipe(
        Effect.map((m) =>
          [...m.values()].sort((a, b) => b.updatedAt - a.updatedAt),
        ),
      ),

      listGamesForDeck: (deckId) =>
        Ref.get(gamesRef).pipe(
          Effect.map((m) =>
            [...m.values()]
              .filter((g) => g.deckId === deckId)
              .sort((a, b) => b.createdAt - a.createdAt),
          ),
        ),

      saveDeck: (deck) =>
        Ref.update(decksRef, (m) => {
          const next = new Map(m);
          next.set(deck.id, deck);
          return next;
        }),

      saveSavedGame: (game) =>
        Ref.update(gamesRef, (m) => {
          const next = new Map(m);
          next.set(game.id, game);
          return next;
        }),
    };

    return service;
  }),
);
