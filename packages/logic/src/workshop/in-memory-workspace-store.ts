import type { Deck, DeckVersion, Game } from "@pokedojo/types";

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
    const gamesRef = yield* Ref.make(new Map<string, Game>());
    const versionsRef = yield* Ref.make(new Map<string, DeckVersion>());

    const service: WorkspaceStoreService = {
      deleteDeck: (id) =>
        Ref.update(decksRef, (m) => {
          const next = new Map(m);
          next.delete(id);
          return next;
        }),

      deleteDeckVersion: (id) =>
        Ref.update(versionsRef, (m) => {
          const next = new Map(m);
          next.delete(id);
          return next;
        }),

      deleteGame: (id) =>
        Ref.update(gamesRef, (m) => {
          const next = new Map(m);
          next.delete(id);
          return next;
        }),

      getDeck: (id) =>
        Ref.get(decksRef).pipe(
          Effect.map((m) => Option.fromNullable(m.get(id))),
        ),

      getDeckVersion: (id) =>
        Ref.get(versionsRef).pipe(
          Effect.map((m) => Option.fromNullable(m.get(id))),
        ),

      getGame: (id) =>
        Ref.get(gamesRef).pipe(
          Effect.map((m) => Option.fromNullable(m.get(id))),
        ),

      listDecks: Ref.get(decksRef).pipe(
        Effect.map((m) =>
          [...m.values()].sort((a, b) => b.updatedAt - a.updatedAt),
        ),
      ),

      listGames: Ref.get(gamesRef).pipe(
        Effect.map((m) => ({ games: [...m.values()].sort((a, b) => b.createdAt - a.createdAt), undecodable: 0 })),
      ),

      listGamesForDeck: (deckId) =>
        Ref.get(gamesRef).pipe(
          Effect.map((m) =>
            [...m.values()]
              .filter((g) => g.deckId === deckId)
              .sort((a, b) => b.createdAt - a.createdAt),
          ),
        ),

      listVersionsForDeck: (deckId) =>
        Ref.get(versionsRef).pipe(
          Effect.map((m) =>
            [...m.values()]
              .filter((v) => v.deckId === deckId)
              .sort((a, b) => a.createdAt - b.createdAt),
          ),
        ),

      saveDeck: (deck) =>
        Ref.update(decksRef, (m) => {
          const next = new Map(m);
          next.set(deck.id, deck);
          return next;
        }),

      saveDeckVersion: (version) =>
        Ref.update(versionsRef, (m) => {
          const next = new Map(m);
          next.set(version.id, version);
          return next;
        }),

      saveGame: (game) =>
        Ref.update(gamesRef, (m) => {
          const next = new Map(m);
          next.set(game.id, game);
          return next;
        }),
    };

    return service;
  }),
);
