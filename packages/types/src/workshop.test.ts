import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { DeckVersionSchema } from "./deck-version.js";
import { DeckSchema } from "./deck.js";
import { GameSummarySchema } from "./game-summary.js";
import { GameSchema } from "./game.js";

describe("Workshop schemas — decode roundtrip", () => {
  it("DeckSchema decodes registry metadata without decklist text", () => {
    const deck = {
      archetype: "Slowking Control",
      createdAt: 1_700_000_000_000,
      currentVersionId: "version-1",
      format: "TEF-30C",
      id: "deck-1",
      name: "Slowking Control",
      notes: "Testing Boomerang Energy line",
      parentDeckId: null,
      ruleset: { id: "standard", label: "Standard" },
      updatedAt: 1_700_000_100_000,
    };
    expect(S.decodeUnknownSync(DeckSchema)(deck)).toEqual(deck);
  });

  it("DeckVersionSchema decodes immutable decklist snapshots", () => {
    const version = {
      changeNote: "initial import",
      createdAt: 1_700_000_000_000,
      deckId: "deck-1",
      decklist: {
        sections: [
          {
            entries: [
              { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
            ],
            type: "Pokémon" as const,
          },
        ],
      },
      id: "version-1",
    };
    expect(S.decodeUnknownSync(DeckVersionSchema)(version)).toEqual(version);
  });

  it("DeckVersionSchema rejects a version without decklist", () => {
    expect(() =>
      S.decodeUnknownSync(DeckVersionSchema)({
        changeNote: null,
        createdAt: 1,
        deckId: "deck-1",
        id: "version-1",
      }),
    ).toThrow();
  });

  it("GameSummarySchema decodes with null winner", () => {
    const summary = {
      firstKnockoutBy: null,
      knockoutsByPlayer: { opponent: 0, self: 0 },
      prizesByPlayer: { opponent: 0, self: 0 },
      totalEntries: 12,
      turnCount: 1,
      winner: null,
    };
    expect(S.decodeUnknownSync(GameSummarySchema)(summary)).toEqual(summary);
  });

  it("GameSummarySchema decodes legacy summary missing first KO as null", () => {
    const legacy = {
      knockoutsByPlayer: { opponent: 0, self: 0 },
      prizesByPlayer: { opponent: 0, self: 0 },
      totalEntries: 12,
      turnCount: 1,
      winner: null,
    };

    expect(S.decodeUnknownSync(GameSummarySchema)(legacy)).toEqual({
      ...legacy,
      firstKnockoutBy: null,
    });
  });

  it("GameSchema decodes with an embedded summary and deck version", () => {
    const game = {
      createdAt: 1_700_000_000_000,
      deckId: "deck-1",
      deckVersionId: "version-1",
      id: "game-1",
      localPlayerName: "cdierkens",
      opponentArchetype: "beedrill",
      opponentArchetypeDetected: "beedrill",
      opponentName: "Wonder_Squid",
      rawLog: "Setup\n...\n",
      summary: {
        firstKnockoutBy: "self" as const,
        knockoutsByPlayer: { opponent: 3, self: 5 },
        prizesByPlayer: { opponent: 3, self: 6 },
        totalEntries: 243,
        turnCount: 9,
        winner: "self" as const,
      },
    };
    expect(S.decodeUnknownSync(GameSchema)(game)).toEqual(game);
  });

  it("GameSchema decodes legacy games missing M1 matchup fields", () => {
    const legacy = {
      createdAt: 1_700_000_000_000,
      deckId: "deck-1",
      deckVersionId: "version-1",
      id: "game-legacy",
      opponentName: "Wonder_Squid",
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

    expect(S.decodeUnknownSync(GameSchema)(legacy)).toEqual({
      ...legacy,
      localPlayerName: null,
      opponentArchetype: null,
      opponentArchetypeDetected: null,
    });
  });

  it("DeckSchema rejects legacy decklistText and missing version pointer", () => {
    expect(() =>
      S.decodeUnknownSync(DeckSchema)({
        createdAt: 1,
        decklistText: "legacy",
        id: "deck-1",
        name: "x",
        notes: "",
        updatedAt: 1,
      }),
    ).toThrow();
  });
});
