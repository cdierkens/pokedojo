import type { Game, SyncedLog } from "@pokedojo/types";

import { battleLogKey } from "@pokedojo/db";
import { InMemorySyncedLogStoreLayer, InMemoryWorkspaceStoreLayer, SyncedLogStore, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { describe, expect, it } from "vitest";

import { importBundleEffect } from "./import-bundle";

const DECK = {
  archetype: null,
  createdAt: 100,
  currentVersionId: "v1",
  format: "standard",
  id: "deck-1",
  name: "Test deck",
  notes: "",
  parentDeckId: null,
  updatedAt: 100,
};

const LEGACY_BUNDLE = {
  decks: [DECK],
  exportedAt: 100,
  games: [],
  version: 2,
  versions: [
    {
      changeNote: null,
      createdAt: 100,
      deckId: "deck-1",
      decklistText: "Pokémon: 1\n1 Slowking SCR 58\n",
      id: "v1",
    },
  ],
};

const MODERN_BUNDLE = {
  decks: [DECK],
  exportedAt: 100,
  games: [],
  version: 2,
  versions: [
    {
      changeNote: null,
      createdAt: 100,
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
      id: "v1",
    },
  ],
};

const Stores = InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer));

const RAW_LOG = "Setup\nme played Slowpoke to the Active Spot.\n";

const GAME: Game = {
  createdAt: 200,
  deckId: "deck-1",
  deckVersionId: "v1",
  id: "game-1",
  localPlayerName: "me",
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "Opponent",
  rawLog: RAW_LOG,
  summary: {
    firstKnockoutBy: null,
    knockoutsByPlayer: { opponent: 0, self: 0 },
    prizesByPlayer: { opponent: 0, self: 0 },
    totalEntries: 0,
    turnCount: 0,
    winner: null,
  },
};

function runImportWithRead(raw: unknown) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const result = yield* importBundleEffect(raw);
      const store = yield* WorkspaceStore;
      const version = yield* store.getDeckVersion("v1");
      return { result, version };
    }).pipe(Effect.provide(Stores)),
  );
}

describe("importBundleEffect", () => {
  it("imports a legacy bundle by migrating decklistText to decklist", async () => {
    const { result, version } = await runImportWithRead(LEGACY_BUNDLE);
    expect(result).toEqual({ decks: 1, games: 0, versions: 1 });

    expect(Option.isSome(version)).toBe(true);
    if (Option.isSome(version)) {
      expect(version.value.decklist).toEqual({
        sections: [
          {
            entries: [
              { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
            ],
            type: "Pokémon",
          },
        ],
      });
    }
  });

  it("imports a modern bundle unchanged", async () => {
    const { result, version } = await runImportWithRead(MODERN_BUNDLE);
    expect(result).toEqual({ decks: 1, games: 0, versions: 1 });

    expect(Option.isSome(version)).toBe(true);
    if (Option.isSome(version)) {
      expect(version.value.decklist).toEqual(MODERN_BUNDLE.versions[0].decklist);
    }
  });
});
describe("importBundleEffect — Synced log records", () => {
  const BUNDLE = { ...MODERN_BUNDLE, games: [GAME] };
  const recordAfter = (setup: Effect.Effect<unknown, unknown, SyncedLogStore>, imports: number) =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* setup;
        for (let i = 0; i < imports; i += 1) yield* importBundleEffect(BUNDLE);
        const logs = yield* SyncedLogStore;
        return Option.getOrNull(yield* logs.get(battleLogKey(RAW_LOG)));
      }).pipe(Effect.provide(Stores)),
    );

  it("records each imported game as an assigned paste record, once across re-imports", async () => {
    expect(await recordAfter(Effect.void, 2)).toMatchObject({
      gameId: "game-1",
      origin: "paste",
      rawLog: null,
      status: "assigned",
    });
  });

  it("assigns a pending record for an imported game's log, taking it out of the Inbox", async () => {
    const pending: SyncedLog = {
      appVersion: "1.4.0",
      gameId: null,
      id: battleLogKey(RAW_LOG),
      origin: "tracker",
      parseError: null,
      playerName: "me",
      preview: null,
      rawLog: RAW_LOG,
      receivedAt: 1,
      savedAt: 1,
      status: "pending",
      tokenId: "token-1",
    };
    const record = await recordAfter(Effect.flatMap(SyncedLogStore, (logs) => logs.create(pending)), 1);
    expect(record).toMatchObject({ gameId: "game-1", origin: "tracker", rawLog: null, status: "assigned" });
  });
});
