import type { Game } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { refreshGameSummary } from "./refresh-game.js";

const RAW_LOG = `Setup
Opponent chose tails for the opening coin flip.
me won the coin toss.
me decided to go first.
me drew 7 cards for the opening hand.
- 7 drawn cards.
   • Slowpoke, Slowking, Ultra Ball, Basic Psychic Energy, Basic Psychic Energy, Poké Pad, Kyurem
Opponent drew 7 cards for the opening hand.
- 7 drawn cards.
me played Slowpoke to the Active Spot.
Opponent played Snorunt to the Active Spot.

me's Turn
me drew Basic Psychic Energy.
me ended their turn.

Opponent's Turn
Opponent drew a card.
Opponent ended their turn.

me's Turn
me drew Slowking.
me evolved Slowpoke to Slowking in the Active Spot.
me's Slowking used Seek Inspiration on Opponent's Snorunt for 110 damage.
Opponent's Snorunt was Knocked Out!
me took a Prize card.
All Prize cards taken. me wins.
`;

const staleGame: Game = {
  createdAt: 1,
  deckId: "deck-1",
  deckVersionId: "version-1",
  id: "game-1",
  localPlayerName: null,
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "someone",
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

const profiles = [
  { archetype: "snorunt-box", coreCards: [], signatureCards: ["Snorunt"] },
];

describe("refreshGameSummary", () => {
  it("re-derives players, summary and detected archetype from the raw log", async () => {
    const refreshed = await Effect.runPromise(refreshGameSummary(staleGame, profiles));
    expect(refreshed.localPlayerName).toBe("me");
    expect(refreshed.opponentName).toBe("Opponent");
    expect(refreshed.summary.winner).toBe("self");
    expect(refreshed.summary.turnCount).toBe(3);
    expect(refreshed.opponentArchetypeDetected).toBe("snorunt-box");
    expect(refreshed.opponentArchetype).toBeNull();
  });

  it("keeps a previously detected archetype", async () => {
    const refreshed = await Effect.runPromise(
      refreshGameSummary({ ...staleGame, opponentArchetypeDetected: "kept" }, profiles),
    );
    expect(refreshed.opponentArchetypeDetected).toBe("kept");
  });

  it("returns the stored game untouched when the log cannot be parsed for players", async () => {
    const broken: Game = { ...staleGame, rawLog: "not a log" };
    const refreshed = await Effect.runPromise(refreshGameSummary(broken, profiles));
    expect(refreshed).toBe(broken);
  });
});
