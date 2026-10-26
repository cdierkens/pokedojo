import type { Deck, DeckVersion, Game } from "@pokedojo/types";

import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import type { WorkspaceStoreService } from "./workspace-store.js";

import { InMemoryWorkspaceStoreLayer } from "./in-memory-workspace-store.js";
import { WorkspaceStore } from "./workspace-store.js";

const sampleDeck: Deck = {
  archetype: "Slowking Control",
  createdAt: 1_700_000_000_000,
  currentVersionId: "version-1",
  format: "TEF-30C",
  id: "deck-1",
  name: "Slowking Control",
  notes: "",
  parentDeckId: null,
  ruleset: { id: "standard", label: "Standard" },
  updatedAt: 1_700_000_100_000,
};

const olderDeck: Deck = {
  ...sampleDeck,
  currentVersionId: "version-2",
  id: "deck-2",
  name: "Older Deck",
  updatedAt: 1_600_000_000_000,
};

const sampleVersion: DeckVersion = {
  changeNote: "initial import",
  createdAt: 1_700_000_000_000,
  deckId: "deck-1",
  decklist: {
    sections: [
      {
        entries: [
          { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
        ],
        type: "Pokémon",
      },
    ],
  },
  id: "version-1",
};

const sampleGame: Game = {
  createdAt: 1_700_000_200_000,
  deckId: "deck-1",
  deckVersionId: "version-1",
  id: "game-1",
  localPlayerName: "cdierkens",
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "Wonder_Squid",
  rawLog: "Setup\n...\n",
  summary: {
    firstKnockoutBy: "self",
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

  it("saves, lists, retrieves, and deletes deck versions", async () => {
    const result = await runWithStore((store) =>
      Effect.gen(function* () {
        yield* store.saveDeckVersion(sampleVersion);
        yield* store.saveDeckVersion({
          ...sampleVersion,
          changeNote: "v2",
          createdAt: 1_700_000_300_000,
          id: "version-2",
        });
        const listed = yield* store.listVersionsForDeck("deck-1");
        const fetched = yield* store.getDeckVersion("version-1");
        yield* store.deleteDeckVersion("version-1");
        const deleted = yield* store.getDeckVersion("version-1");
        return { deleted, fetched, listed };
      }),
    );
    expect(result.listed.map((v) => v.id)).toEqual(["version-1", "version-2"]);
    expect(Option.getOrThrow(result.fetched)).toEqual(sampleVersion);
    expect(Option.isNone(result.deleted)).toBe(true);
  });

  it("filters games by deckId", async () => {
    const games = await runWithStore((store) =>
      Effect.gen(function* () {
        yield* store.saveGame(sampleGame);
        yield* store.saveGame({ ...sampleGame, deckId: "deck-2", id: "game-2" });
        return yield* store.listGamesForDeck("deck-1");
      }),
    );
    expect(games).toHaveLength(1);
    expect(games[0]?.id).toBe("game-1");
  });

  it("orders games by createdAt descending", async () => {
    const games = await runWithStore((store) =>
      Effect.gen(function* () {
        yield* store.saveGame(sampleGame);
        yield* store.saveGame({
          ...sampleGame,
          createdAt: 1_700_000_300_000,
          id: "game-2",
        });
        return yield* store.listGamesForDeck("deck-1");
      }),
    );
    expect(games.map((g) => g.id)).toEqual(["game-2", "game-1"]);
  });

  it("lists every game across decks, newest first", async () => {
    const games = await runWithStore((store) =>
      Effect.gen(function* () {
        yield* store.saveGame(sampleGame);
        yield* store.saveGame({ ...sampleGame, createdAt: 1_700_000_300_000, deckId: "deck-gone", id: "game-2" });
        return yield* store.listGames;
      }),
    );
    expect(games.undecodable).toBe(0);
    expect(games.games.map((g) => g.id)).toEqual(["game-2", "game-1"]);
  });
});
