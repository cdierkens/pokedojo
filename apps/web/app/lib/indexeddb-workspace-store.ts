import type { WorkspaceStoreService } from "@pokedojo/logic";
import type { Deck, DeckVersion, Game } from "@pokedojo/types";

import { WorkspaceStore, WorkspaceStoreError } from "@pokedojo/logic";
import { DeckSchema, DeckVersionSchema, GameSchema } from "@pokedojo/types";
import { Effect, Layer, Option, Schema } from "effect";
import { createStore, del, get, keys, set } from "idb-keyval";

const DECK_DB = "pokedojo-workshop-decks";
const GAME_DB = "pokedojo-workshop-games";
const VERSION_DB = "pokedojo-workshop-versions";
const STORE = "kv";

const decodeDeck = Schema.decodeUnknown(DeckSchema);
const decodeGame = Schema.decodeUnknown(GameSchema);
const decodeDeckVersion = Schema.decodeUnknown(DeckVersionSchema);

function fail(message: string, cause?: unknown) {
  return new WorkspaceStoreError({ cause, message });
}

function wrap<A>(promise: () => Promise<A>, message: string) {
  return Effect.tryPromise({
    catch: (cause) => fail(message, cause),
    try: promise,
  });
}

/**
 * Browser-only IndexedDB-backed `WorkspaceStore` Layer.
 *
 * Uses `idb-keyval` with two separate object stores (decks, games).
 * Values are decoded via `@effect/schema` on read so corrupted or
 * shape-drifted rows produce a `WorkspaceStoreError` rather than
 * propagating an untyped payload into the UI.
 */
export const IndexedDbWorkspaceStoreLayer = Layer.effect(
  WorkspaceStore,
  Effect.sync((): WorkspaceStoreService => {
    const decks = createStore(DECK_DB, STORE);
    const games = createStore(GAME_DB, STORE);
    const versions = createStore(VERSION_DB, STORE);

    const service: WorkspaceStoreService = {
      deleteDeck: (id) => wrap(() => del(id, decks), "deleteDeck failed"),

      deleteDeckVersion: (id) =>
        wrap(() => del(id, versions), "deleteDeckVersion failed"),

      deleteGame: (id) => wrap(() => del(id, games), "deleteGame failed"),

      getDeck: (id) =>
        Effect.gen(function* () {
          const raw = yield* wrap(
            () => get<unknown>(id, decks),
            "getDeck failed",
          );
          if (raw === undefined) return Option.none<Deck>();
          const decoded = yield* decodeDeck(raw).pipe(
            Effect.mapError((cause) => fail("getDeck: decode failed", cause)),
          );
          return Option.some(decoded);
        }),

      getDeckVersion: (id) =>
        Effect.gen(function* () {
          const raw = yield* wrap(
            () => get<unknown>(id, versions),
            "getDeckVersion failed",
          );
          if (raw === undefined) return Option.none<DeckVersion>();
          const decoded = yield* decodeDeckVersion(raw).pipe(
            Effect.mapError((cause) =>
              fail("getDeckVersion: decode failed", cause),
            ),
          );
          return Option.some(decoded);
        }),

      getGame: (id) =>
        Effect.gen(function* () {
          const raw = yield* wrap(
            () => get<unknown>(id, games),
            "getGame failed",
          );
          if (raw === undefined) return Option.none<Game>();
          const decoded = yield* decodeGame(raw).pipe(
            Effect.mapError((cause) => fail("getGame: decode failed", cause)),
          );
          return Option.some(decoded);
        }),

      listDecks: Effect.gen(function* () {
        const allKeys = yield* wrap(() => keys(decks), "listDecks: keys");
        const raws = yield* Effect.all(
          allKeys.map((k) =>
            wrap(() => get<unknown>(k, decks), "listDecks: get"),
          ),
        );
        const decoded = yield* Effect.all(
          raws
            .filter((r): r is object => r !== undefined && r !== null)
            .map((r) =>
              decodeDeck(r).pipe(
                Effect.mapError((cause) =>
                  fail("listDecks: decode failed", cause),
                ),
              ),
            ),
        );
        return [...decoded].sort((a, b) => b.updatedAt - a.updatedAt);
      }),

      listGamesForDeck: (deckId) =>
        Effect.gen(function* () {
          const allKeys = yield* wrap(
            () => keys(games),
            "listGamesForDeck: keys",
          );
          const raws = yield* Effect.all(
            allKeys.map((k) =>
              wrap(() => get<unknown>(k, games), "listGamesForDeck: get"),
            ),
          );
          const decoded = yield* Effect.all(
            raws
              .filter((r): r is object => r !== undefined && r !== null)
              .map((r) =>
                decodeGame(r).pipe(
                  Effect.mapError((cause) =>
                    fail("listGamesForDeck: decode failed", cause),
                  ),
                ),
              ),
          );
          return decoded
            .filter((g) => g.deckId === deckId)
            .sort((a, b) => b.createdAt - a.createdAt);
        }),

      listVersionsForDeck: (deckId) =>
        Effect.gen(function* () {
          const allKeys = yield* wrap(
            () => keys(versions),
            "listVersionsForDeck: keys",
          );
          const raws = yield* Effect.all(
            allKeys.map((k) =>
              wrap(() => get<unknown>(k, versions), "listVersionsForDeck: get"),
            ),
          );
          const decoded = yield* Effect.all(
            raws
              .filter((r): r is object => r !== undefined && r !== null)
              .map((r) =>
                decodeDeckVersion(r).pipe(
                  Effect.mapError((cause) =>
                    fail("listVersionsForDeck: decode failed", cause),
                  ),
                ),
              ),
          );
          return decoded
            .filter((v) => v.deckId === deckId)
            .sort((a, b) => a.createdAt - b.createdAt);
        }),

      saveDeck: (deck) =>
        wrap(() => set(deck.id, deck, decks), "saveDeck failed"),

      saveDeckVersion: (version) =>
        wrap(
          () => set(version.id, version, versions),
          "saveDeckVersion failed",
        ),

      saveGame: (game) =>
        wrap(() => set(game.id, game, games), "saveGame failed"),
    };

    return service;
  }),
);
