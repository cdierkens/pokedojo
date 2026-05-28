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
          active: { cardId: "sv06-128", name: "Dreepy" },
          bench: [
            { cardId: "sv06-128", name: "Dreepy" },
            { cardId: "sv06-128", name: "Dreepy" },
          ],
          deckCount: 50,
          discard: [{ cardId: "sv05-144", name: "Buddy-Buddy Poffin" }],
          energyAttached: [],
          hand: [
            { cardId: "sv02-185", name: "Iono" },
            { cardId: "sv01-191", name: "Rare Candy" },
            { cardId: "sv06-129", name: "Drakloak" },
            { cardId: "sv06-130", name: "Dragapult ex" },
          ],
          prizes: 6,
          stadium: null,
        },
        correctAction: { cardId: "sv05-144", type: "PLAY_ITEM" },
        difficulty: "intermediate",
        explanation: {
          alternatives: [
            {
              action: { cardId: "sv02-185", type: "PLAY_SUPPORTER" },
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
          active: { cardId: "sv06-128", name: "Dreepy" },
          bench: [
            { cardId: "sv06-128", name: "Dreepy" },
            { cardId: "sv06-128", name: "Dreepy" },
          ],
          deckCount: 48,
          discard: [
            { cardId: "sv05-144", name: "Buddy-Buddy Poffin" },
            { cardId: "sv02-185", name: "Iono" },
          ],
          energyAttached: [],
          hand: [
            { cardId: "sv01-191", name: "Rare Candy" },
            { cardId: "sv06-129", name: "Drakloak" },
            { cardId: "sv06-130", name: "Dragapult ex" },
            { cardId: "sv06-128", name: "Dreepy" },
          ],
          prizes: 6,
          stadium: null,
        },
        correctAction: { cardId: "sv02-185", type: "PLAY_SUPPORTER" },
        difficulty: "beginner",
        explanation: {
          alternatives: [],
          why: "With search items exhausted, Iono refreshes the hand. As the only Supporter available, the play is straightforward.",
        },
      },
      {
        actionIndex: 2,
        boardAfter: {
          active: { cardId: "sv06-128", name: "Dreepy" },
          bench: [
            { cardId: "sv06-128", name: "Dreepy" },
            { cardId: "sv06-128", name: "Dreepy" },
            { cardId: "sv06-128", name: "Dreepy" },
          ],
          deckCount: 48,
          discard: [
            { cardId: "sv05-144", name: "Buddy-Buddy Poffin" },
            { cardId: "sv02-185", name: "Iono" },
          ],
          energyAttached: [],
          hand: [
            { cardId: "sv01-191", name: "Rare Candy" },
            { cardId: "sv06-129", name: "Drakloak" },
            { cardId: "sv06-130", name: "Dragapult ex" },
          ],
          prizes: 6,
          stadium: null,
        },
        correctAction: { cardId: "sv06-128", type: "PLAY_POKEMON" },
        difficulty: "beginner",
        explanation: {
          alternatives: [],
          why: "Benching Dreepy establishes additional evolution targets for Dragapult ex. More bench targets means more flexibility on future turns.",
        },
      },
    ],
    decklists: {
      opponent: [
        { cardId: "sv03-026", name: "Charmander" },
        { cardId: "sv03-027", name: "Charmeleon" },
        { cardId: "sv03-125", name: "Charizard ex" },
        { cardId: "sv01-191", name: "Rare Candy" },
      ],
      player: [
        { cardId: "sv06-128", name: "Dreepy" },
        { cardId: "sv06-129", name: "Drakloak" },
        { cardId: "sv06-130", name: "Dragapult ex" },
        { cardId: "sv05-144", name: "Buddy-Buddy Poffin" },
        { cardId: "sv02-185", name: "Iono" },
        { cardId: "sv01-191", name: "Rare Candy" },
      ],
    },
    description:
      "Moffitt demonstrates optimal turn 1 sequencing: play search items before draw supporters to maximize card quality.",
    difficulty: "intermediate",
    generatedAt: "2026-05-28T12:00:00Z",
    gymSlug: "play-like-a-pro",
    initialBoard: {
      opponent: {
        active: { cardId: "sv03-026", name: "Charmander" },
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
        active: { cardId: "sv06-128", name: "Dreepy" },
        bench: [],
        deckCount: 53,
        discard: [],
        energyAttached: [],
        hand: [
          { cardId: "sv05-144", name: "Buddy-Buddy Poffin" },
          { cardId: "sv02-185", name: "Iono" },
          { cardId: "sv01-191", name: "Rare Candy" },
          { cardId: "sv06-129", name: "Drakloak" },
          { cardId: "sv06-130", name: "Dragapult ex" },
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
