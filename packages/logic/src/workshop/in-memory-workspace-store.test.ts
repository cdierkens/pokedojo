import type { Deck, SavedGame } from "@pokedojo/types";

import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import type { WorkspaceStoreService } from "./workspace-store.js";

import { InMemoryWorkspaceStoreLayer } from "./in-memory-workspace-store.js";
import { WorkspaceStore } from "./workspace-store.js";

const sampleDeck: Deck = {
  createdAt: 1_700_000_000_000,
  decklistText: "Pokémon: 1\n1 Slowking SCR 58\n",
  id: "deck-1",
  name: "Slowking Control",
  notes: "",
  updatedAt: 1_700_000_100_000,
};

const olderDeck: Deck = {
  ...sampleDeck,
  id: "deck-2",
  name: "Older Deck",
  updatedAt: 1_600_000_000_000,
};

const sampleSavedGame: SavedGame = {
  createdAt: 1_700_000_200_000,
  deckId: "deck-1",
  id: "game-1",
  opponentName: "Wonder_Squid",
  rawLog: "Setup\n...\n",
  summary: {
    coverage: 1,
      knockoutsByPlayer: { opponent: 3, self: 5 },
    prizesByPlayer: { opponent: 3, self: 6 },
    totalEntries: 243,
    turnCount: 9,
    winner: "self",
  },
};

function runWithStore<A>(
  program: (store: WorkspaceStoreService) => Effect.Effect<A, unknown, never>,
) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      return yield* program(store);
    }).pipe(Effect.provide(InMemoryWorkspaceStoreLayer)),
  );
}

describe("InMemoryWorkspaceStore", () => {
  it("saves and retrieves a deck", async () => {
    const found = await runWithStore((store) =>
      Effect.gen(function* () {
        yield* store.saveDeck(sampleDeck);
        return yield* store.getDeck("deck-1");
      }),
    );
    expect(Option.isSome(found)).toBe(true);
    if (Option.isSome(found)) expect(found.value).toEqual(sampleDeck);
  });

  it("returns None for a missing deck", async () => {
    const found = await runWithStore((store) => store.getDeck("nope"));
    expect(Option.isNone(found)).toBe(true);
  });

  it("lists decks sorted by updatedAt descending", async () => {
    const decks = await runWithStore((store) =>
      Effect.gen(function* () {
        yield* store.saveDeck(olderDeck);
        yield* store.saveDeck(sampleDeck);
        return yield* store.listDecks;
      }),
    );
    expect(decks.map((d) => d.id)).toEqual(["deck-1", "deck-2"]);
  });

  it("deletes a deck", async () => {
    const after = await runWithStore((store) =>
      Effect.gen(function* () {
        yield* store.saveDeck(sampleDeck);
        yield* store.deleteDeck("deck-1");
        return yield* store.getDeck("deck-1");
      }),
    );
    expect(Option.isNone(after)).toBe(true);
  });

  it("filters games by deckId", async () => {
    const games = await runWithStore((store) =>
      Effect.gen(function* () {
        yield* store.saveSavedGame(sampleSavedGame);
        yield* store.saveSavedGame({ ...sampleSavedGame, deckId: "deck-2", id: "game-2" });
        return yield* store.listGamesForDeck("deck-1");
      }),
    );
    expect(games).toHaveLength(1);
    expect(games[0].id).toBe("game-1");
  });

  it("orders games by createdAt descending", async () => {
    const games = await runWithStore((store) =>
      Effect.gen(function* () {
        yield* store.saveSavedGame(sampleSavedGame);
        yield* store.saveSavedGame({
          ...sampleSavedGame,
          createdAt: 1_700_000_300_000,
          id: "game-2",
        });
        return yield* store.listGamesForDeck("deck-1");
      }),
    );
    expect(games.map((g) => g.id)).toEqual(["game-2", "game-1"]);
  });
});
