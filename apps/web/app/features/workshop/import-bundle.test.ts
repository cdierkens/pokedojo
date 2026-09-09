import { InMemoryWorkspaceStoreLayer, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Option } from "effect";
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

function runImportWithRead(raw: unknown) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const result = yield* importBundleEffect(raw);
      const store = yield* WorkspaceStore;
      const version = yield* store.getDeckVersion("v1");
      return { result, version };
    }).pipe(Effect.provide(InMemoryWorkspaceStoreLayer)),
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