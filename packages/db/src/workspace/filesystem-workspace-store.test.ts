import type { Deck, DeckVersion, Game } from "@pokedojo/types";

import { FileSystem } from "@effect/platform";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { WorkspaceStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { workspaceStoreFileSystemLayer } from "./filesystem-workspace-store.js";

const root = `${process.cwd()}/.agent-scratch/workspace-store-fs`;

const sampleDeck: Deck = {
  archetype: "Slowking Control",
  createdAt: 1_700_000_000_000,
  currentVersionId: "version-1",
  format: "standard",
  id: "deck-1",
  name: "Slowking Control",
  notes: "",
  parentDeckId: null,
  updatedAt: 1_700_000_100_000,
};

const sampleVersion: DeckVersion = {
  changeNote: "initial import",
  createdAt: 1_700_000_000_000,
  deckId: "deck-1",
  decklistText: "Pokémon: 1\n1 Slowking SCR 58\n",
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

const TestLayer = workspaceStoreFileSystemLayer(root).pipe(
  Layer.provide(NodeFileSystem.layer),
);

function run<A>(program: Effect.Effect<A, unknown, WorkspaceStore>) {
  return Effect.runPromise(program.pipe(Effect.provide(TestLayer)));
}

beforeEach(async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const exists = yield* fs.exists(root);
      if (exists) yield* fs.remove(root, { recursive: true });
    }).pipe(Effect.provide(NodeFileSystem.layer)),
  );
});

describe("FileSystemWorkspaceStore", () => {
  it("persists decks, versions, and games as workspace records", async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeck(sampleDeck);
        yield* store.saveDeckVersion(sampleVersion);
        yield* store.saveGame(sampleGame);
      }),
    );

    const result = await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        const deck = yield* store.getDeck("deck-1");
        const version = yield* store.getDeckVersion("version-1");
        const games = yield* store.listGamesForDeck("deck-1");
        return { deck, games, version };
      }),
    );

    expect(Option.getOrThrow(result.deck)).toEqual(sampleDeck);
    expect(Option.getOrThrow(result.version)).toEqual(sampleVersion);
    expect(result.games).toEqual([sampleGame]);
  });

  it("lists versions chronologically and decks by updatedAt descending", async () => {
    const result = await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeck(sampleDeck);
        yield* store.saveDeck({ ...sampleDeck, id: "deck-2", updatedAt: 2 });
        yield* store.saveDeckVersion({ ...sampleVersion, createdAt: 2, id: "version-2" });
        yield* store.saveDeckVersion(sampleVersion);
        const decks = yield* store.listDecks;
        const versions = yield* store.listVersionsForDeck("deck-1");
        return { decks, versions };
      }),
    );

    expect(result.decks.map((deck) => deck.id)).toEqual(["deck-1", "deck-2"]);
    expect(result.versions.map((version) => version.id)).toEqual(["version-2", "version-1"]);
  });


  it("skips corrupt JSON records while listing decks", async () => {
    const decksDir = `${root}/decks`;
    await Effect.runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory(decksDir, { recursive: true });
        yield* fs.writeFileString(`${decksDir}/corrupt.json`, "{not-json");
      }).pipe(Effect.provide(NodeFileSystem.layer)),
    );

    const decks = await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeck(sampleDeck);
        return yield* store.listDecks;
      }),
    );

    expect(decks).toEqual([sampleDeck]);
  });

  it("deletes records and returns None for missing ids", async () => {
    const result = await run(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeck(sampleDeck);
        yield* store.saveDeckVersion(sampleVersion);
        yield* store.saveGame(sampleGame);
        yield* store.deleteDeck("deck-1");
        yield* store.deleteDeckVersion("version-1");
        yield* store.deleteGame("game-1");
        const deck = yield* store.getDeck("deck-1");
        const version = yield* store.getDeckVersion("version-1");
        const game = yield* store.getGame("game-1");
        return { deck, game, version };
      }),
    );

    expect(Option.isNone(result.deck)).toBe(true);
    expect(Option.isNone(result.version)).toBe(true);
    expect(Option.isNone(result.game)).toBe(true);
  });
});
