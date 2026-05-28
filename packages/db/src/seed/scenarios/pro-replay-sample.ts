import type { ProReplayScenario } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

/**
 * Sample "Play Like a Pro" scenario from a real VOD.
 * LA Regionals 2026, Top 8: Moffitt (Dragapult ex) vs Phelan (Charizard ex)
 * Turn 1 — optimal sequencing: search items before draw supporters.
 */
export const proReplaySample: SeedEntry<ProReplayScenario> = {
  collection: "scenarios",
  data: {
    actions: [
      {
        actionIndex: 0,
        boardAfter: {
          active: { cardId: "sv6-092", name: "Dreepy" },
          bench: [{ cardId: "sv6-092", name: "Dreepy" }],
          deckCount: 51,
          discard: [],
          energyAttached: [],
          hand: [
            { cardId: "sv7-091", name: "Buddy-Buddy Poffin" },
            { cardId: "sv8-158", name: "Iono" },
            { cardId: "sv5-161", name: "Rare Candy" },
            { cardId: "sv6-093", name: "Drakloak" },
          ],
          prizes: 6,
          stadium: null,
        },
        correctAction: { cardId: "sv7-091", type: "PLAY_ITEM" },
        difficulty: "intermediate",
        explanation: {
          alternatives: [
            {
              action: { cardId: "sv8-158", type: "PLAY_SUPPORTER" },
              reasoning:
                "Playing Iono first shuffles your hand away before using search items to thin the deck. Always search first, then draw.",
            },
          ],
          why: "Buddy-Buddy Poffin searches for two Basic Pokémon with 70 HP or less. Playing search items before draw supporters maximizes draw quality by thinning known targets from the deck.",
        },
      },
      {
        actionIndex: 1,
        boardAfter: {
          active: { cardId: "sv6-092", name: "Dreepy" },
          bench: [{ cardId: "sv6-092", name: "Dreepy" }],
          deckCount: 51,
          discard: [],
          energyAttached: [],
          hand: [
            { cardId: "sv5-161", name: "Rare Candy" },
            { cardId: "sv6-093", name: "Drakloak" },
            { cardId: "sv6-094", name: "Dragapult ex" },
            { cardId: "sv6-092", name: "Dreepy" },
          ],
          prizes: 6,
          stadium: null,
        },
        correctAction: { cardId: "sv8-158", type: "PLAY_SUPPORTER" },
        difficulty: "beginner",
        explanation: {
          alternatives: [],
          why: "With search items exhausted, Iono refreshes the hand. As the only Supporter available, the play is straightforward.",
        },
      },
      {
        actionIndex: 2,
        boardAfter: {
          active: { cardId: "sv6-092", name: "Dreepy" },
          bench: [
            { cardId: "sv6-092", name: "Dreepy" },
            { cardId: "sv6-092", name: "Dreepy" },
          ],
          deckCount: 51,
          discard: [],
          energyAttached: [],
          hand: [
            { cardId: "sv5-161", name: "Rare Candy" },
            { cardId: "sv6-093", name: "Drakloak" },
            { cardId: "sv6-094", name: "Dragapult ex" },
          ],
          prizes: 6,
          stadium: null,
        },
        correctAction: { cardId: "sv6-092", type: "PLAY_POKEMON" },
        difficulty: "beginner",
        explanation: {
          alternatives: [],
          why: "Benching Dreepy establishes additional evolution targets for Dragapult ex. More bench targets means more flexibility on future turns.",
        },
      },
    ],
    decklists: {
      opponent: [
        { cardId: "sv4-006", name: "Charmander" },
        { cardId: "sv4-035", name: "Charmeleon" },
        { cardId: "sv4-054", name: "Charizard ex" },
        { cardId: "sv5-161", name: "Rare Candy" },
      ],
      player: [
        { cardId: "sv6-092", name: "Dreepy" },
        { cardId: "sv6-093", name: "Drakloak" },
        { cardId: "sv6-094", name: "Dragapult ex" },
        { cardId: "sv7-091", name: "Buddy-Buddy Poffin" },
        { cardId: "sv8-158", name: "Iono" },
        { cardId: "sv5-161", name: "Rare Candy" },
      ],
    },
    description:
      "Moffitt demonstrates optimal turn 1 sequencing: play search items before draw supporters to maximize card quality.",
    difficulty: "intermediate",
    generatedAt: "2026-05-28T12:00:00Z",
    gymSlug: "play-like-a-pro",
    initialBoard: {
      opponent: {
        active: { cardId: "sv4-006", name: "Charmander" },
        bench: [],
        deckCount: 53,
        discard: [],
        energyAttached: [],
        hand: [],
        prizes: 6,
        stadium: null,
      },
      opponentHandCount: 7,
      player: {
        active: { cardId: "sv6-092", name: "Dreepy" },
        bench: [],
        deckCount: 53,
        discard: [],
        energyAttached: [],
        hand: [
          { cardId: "sv7-091", name: "Buddy-Buddy Poffin" },
          { cardId: "sv8-158", name: "Iono" },
          { cardId: "sv5-161", name: "Rare Candy" },
          { cardId: "sv6-093", name: "Drakloak" },
          { cardId: "sv6-094", name: "Dragapult ex" },
        ],
        prizes: 6,
        stadium: null,
      },
    },
    runId: "seed-001",
    slug: "la-regionals-2026-t8-moffitt-vs-phelan-t1",
    sourceItemId: "yt:dQw4w9WgXcQ",
    sourceMatch: {
      deckA: "Dragapult ex",
      deckB: "Charizard ex",
      eventName: "LA Regionals 2026",
      playerA: "Nicholas Moffitt",
      playerB: "Xavier Phelan",
      stage: "Top 8",
      winner: "Nicholas Moffitt",
    },
    title: "Turn 1: Search before draw (Dragapult ex vs Charizard ex)",
    turnNumber: 1,
    winnerSide: "a",
  },
  id: "scn_pro-replay-sample-001",
};
