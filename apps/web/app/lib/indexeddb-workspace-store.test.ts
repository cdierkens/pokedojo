import "fake-indexeddb/auto";

import type { Deck, DeckVersion, Game } from "@pokedojo/types";

import { InMemoryWorkspaceStoreLayer, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { clear, createStore } from "idb-keyval";
import { beforeEach, describe, expect, it } from "vitest";

import { IndexedDbWorkspaceStoreLayer } from "./indexeddb-workspace-store";

const sampleDeck: Deck = {
  archetype: null,
  createdAt: 1_700_000_000_000,
  currentVersionId: "version-1",
  format: "standard",
  id: "deck-1",
  name: "My Deck",
  notes: "",
  parentDeckId: null,
  updatedAt: 1_700_000_100_000,
};

const sampleVersion: DeckVersion = {
  changeNote: "initial import",
  createdAt: 1_700_000_000_000,
  deckId: "deck-1",
  decklistText: "Pokémon: 1\n1 Pikachu SVI 1\n",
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
  opponentName: "Opponent",
  rawLog: "Setup\n",
  summary: {
    firstKnockoutBy: null,
    knockoutsByPlayer: { opponent: 0, self: 0 },
    prizesByPlayer: { opponent: 0, self: 0 },
    totalEntries: 0,
    turnCount: 0,
    winner: null,
  },
};

async function reset() {
  await clear(createStore("pokedojo-workshop-decks", "kv"));
  await clear(createStore("pokedojo-workshop-games", "kv"));
  await clear(createStore("pokedojo-workshop-versions", "kv"));
}

function run<A>(program: Effect.Effect<A, unknown, WorkspaceStore>) {
  return Effect.runPromise(program.pipe(Effect.provide(IndexedDbWorkspaceStoreLayer)));
}

describe("IndexedDbWorkspaceStoreLayer", () => {
  beforeEach(async () => {
    await reset();
  });

  it("persists a deck across store instances", async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeck(sampleDeck);
      }),
    );
    const fetched = await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        return yield* store.getDeck("deck-1");
      }),
    );
    expect(Option.isSome(fetched)).toBe(true);
    expect(Option.getOrThrow(fetched).name).toBe("My Deck");
  });

  it("lists decks sorted by updatedAt descending", async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeck(sampleDeck);
        yield* store.saveDeck({
          ...sampleDeck,
          id: "deck-2",
          name: "Newer",
          updatedAt: 1_700_000_500_000,
        });
      }),
    );
    const decks = await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        return yield* store.listDecks;
      }),
    );
    expect(decks.map((d) => d.id)).toEqual(["deck-2", "deck-1"]);
  });



  it("persists deck versions across store instances", async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeckVersion(sampleVersion);
      }),
    );
    const fetched = await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        return yield* store.getDeckVersion("version-1");
      }),
    );
    expect(Option.getOrThrow(fetched)).toEqual(sampleVersion);
  });

  it("lists versions for a deck in chronological order", async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeckVersion({ ...sampleVersion, createdAt: 1_700_000_100_000, id: "version-2" });
        yield* store.saveDeckVersion(sampleVersion);
      }),
    );
    const versions = await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        return yield* store.listVersionsForDeck("deck-1");
      }),
    );
    expect(versions.map((v) => v.id)).toEqual(["version-1", "version-2"]);
  });

  it("filters games by deck id", async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveGame(sampleGame);
        yield* store.saveGame({ ...sampleGame, deckId: "deck-2", id: "game-2" });
      }),
    );
    const games = await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        return yield* store.listGamesForDeck("deck-1");
      }),
    );
    expect(games.map((g) => g.id)).toEqual(["game-1"]);
  });

  it("deletes a deck", async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeck(sampleDeck);
        yield* store.deleteDeck("deck-1");
      }),
    );
    const fetched = await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        return yield* store.getDeck("deck-1");
      }),
    );
    expect(Option.isNone(fetched)).toBe(true);
  });
});

// Sanity: in-memory layer still works alongside for parity
describe("InMemoryWorkspaceStoreLayer parity smoke", () => {
  it("provides the same shape", async () => {
    const decks = await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        return yield* store.listDecks;
      }).pipe(Effect.provide(Layer.fresh(InMemoryWorkspaceStoreLayer))),
    );
    expect(decks).toEqual([]);
  });
});
