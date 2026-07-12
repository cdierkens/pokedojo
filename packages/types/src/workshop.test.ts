import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { DeckSchema } from "./deck.js";
import { GameSummarySchema } from "./game-summary.js";
import { SavedGameSchema } from "./saved-game.js";

describe("Workshop schemas — decode roundtrip", () => {
  it("DeckSchema decodes a well-formed deck", () => {
    const deck = {
      createdAt: 1_700_000_000_000,
      decklistText: "Pokémon: 1\n1 Slowking SCR 58\n",
      id: "deck-1",
      name: "Slowking Control",
      notes: "Testing Boomerang Energy line",
      updatedAt: 1_700_000_100_000,
    };
    expect(S.decodeUnknownSync(DeckSchema)(deck)).toEqual(deck);
  });

  it("GameSummarySchema decodes with null winner", () => {
    const summary = {
      coverage: 1,
      knockoutsByPlayer: { opponent: 0, self: 0 },
      prizesByPlayer: { opponent: 0, self: 0 },
      totalEntries: 12,
      turnCount: 1,
      winner: null,
    };
    expect(S.decodeUnknownSync(GameSummarySchema)(summary)).toEqual(summary);
  });

  it("SavedGameSchema decodes with an embedded summary", () => {
    const game = {
      createdAt: 1_700_000_000_000,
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
        winner: "self" as const,
      },
    };
    expect(S.decodeUnknownSync(SavedGameSchema)(game)).toEqual(game);
  });

  it("DeckSchema rejects missing required fields", () => {
    expect(() =>
      S.decodeUnknownSync(DeckSchema)({ id: "deck-1", name: "x" }),
    ).toThrow();
  });
});
