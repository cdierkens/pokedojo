import type { Game } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { buildMatchupDossier } from "./matchup-dossier.js";

function game(overrides: Partial<Game>): Game {
  return {
    createdAt: 1,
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
    ...overrides,
  };
}

describe("buildMatchupDossier", () => {
  it("groups games by opponent archetype and joins baselines", () => {
    const rows = buildMatchupDossier({
      baselines: [
        {
          archetype: "grimmsnarl-froslass",
          formatWindow: "TEF-POR",
          lastUpdated: "2026-08-10T00:00:00.000Z",
          matchCount: 312,
          opponentArchetype: "gholdengo",
          winPct: 45,
        },
      ],
      deckArchetype: "grimmsnarl-froslass",
      games: [
        game({
          id: "win",
          opponentArchetype: "gholdengo",
          summary: {
            firstKnockoutBy: "self",
            knockoutsByPlayer: { opponent: 1, self: 2 },
            prizesByPlayer: { opponent: 4, self: 6 },
            totalEntries: 10,
            turnCount: 8,
            winner: "self",
          },
        }),
        game({
          id: "loss",
          opponentArchetype: "gholdengo",
          summary: {
            firstKnockoutBy: "opponent",
            knockoutsByPlayer: { opponent: 2, self: 1 },
            prizesByPlayer: { opponent: 6, self: 4 },
            totalEntries: 12,
            turnCount: 9,
            winner: "opponent",
          },
        }),
        game({
          id: "unfinished",
          opponentArchetype: null,
          summary: {
            firstKnockoutBy: null,
            knockoutsByPlayer: { opponent: 0, self: 0 },
            prizesByPlayer: { opponent: 0, self: 0 },
            totalEntries: 3,
            turnCount: 2,
            winner: null,
          },
        }),
      ],
    });

    expect(rows).toEqual([
      {
        avgTurnCount: 8.5,
        baselineMatchCount: 312,
        expectedWinPct: 45,
        firstKoBySelf: 1,
        gameIds: ["win", "loss"],
        losses: 1,
        opponentArchetype: "gholdengo",
        unfinished: 0,
        wins: 1,
      },
      {
        avgTurnCount: 2,
        baselineMatchCount: null,
        expectedWinPct: null,
        firstKoBySelf: 0,
        gameIds: ["unfinished"],
        losses: 0,
        opponentArchetype: null,
        unfinished: 1,
        wins: 0,
      },
    ]);
  });
});

describe("buildMatchupDossier detected fallback", () => {
  it("groups unconfirmed games by detected archetype", () => {
    const rows = buildMatchupDossier({
      baselines: [],
      deckArchetype: "grimmsnarl-froslass",
      games: [
        game({ id: "g1", opponentArchetype: null, opponentArchetypeDetected: "dragapult" }),
        game({ id: "g2", opponentArchetype: "dragapult", opponentArchetypeDetected: null }),
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.opponentArchetype).toBe("dragapult");
    expect(rows[0]?.gameIds).toEqual(["g1", "g2"]);
  });

  it("prefers confirmed archetype over detected", () => {
    const rows = buildMatchupDossier({
      baselines: [],
      deckArchetype: "grimmsnarl-froslass",
      games: [
        game({ id: "g1", opponentArchetype: "gholdengo", opponentArchetypeDetected: "dragapult" }),
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.opponentArchetype).toBe("gholdengo");
  });
});
