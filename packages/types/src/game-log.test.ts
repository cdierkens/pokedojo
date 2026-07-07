import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  GAME_LOG_ENTRY_KINDS,
  GameLogEntrySchema,
} from "./game-log.js";

// Every entry has: kind, player, turnNumber, meta
// One fixture per kind, covering setup (turn 0) and mid-game (turn N).

const fixtures: readonly { input: unknown; kind: string; }[] = [
  {
    input: {
      kind: "COIN_FLIP",
      meta: { reason: "opening", result: "tails" },
      player: "opponent",
      turnNumber: 0,
    },
    kind: "COIN_FLIP",
  },
  {
    input: {
      kind: "TURN_ORDER_CHOICE",
      meta: { goesFirst: true },
      player: "self",
      turnNumber: 0,
    },
    kind: "TURN_ORDER_CHOICE",
  },
  {
    input: {
      kind: "OPENING_HAND_DRAW",
      meta: { count: 7, revealed: ["Ultra Ball", "Slowpoke"] },
      player: "self",
      turnNumber: 0,
    },
    kind: "OPENING_HAND_DRAW",
  },
  {
    input: { kind: "TURN_START", meta: {}, player: "self", turnNumber: 1 },
    kind: "TURN_START",
  },
  {
    input: { kind: "TURN_END", meta: {}, player: "self", turnNumber: 1 },
    kind: "TURN_END",
  },
  {
    input: {
      kind: "DRAW_FOR_TURN",
      meta: { count: 1, revealed: ["Basic Psychic Energy"] },
      player: "self",
      turnNumber: 2,
    },
    kind: "DRAW_FOR_TURN",
  },
  {
    input: {
      kind: "DRAW_EFFECT",
      meta: {
        count: 2,
        revealed: ["Latias ex", "Smoochum"],
        source: "Telepathic Psychic Energy",
      },
      player: "self",
      turnNumber: 1,
    },
    kind: "DRAW_EFFECT",
  },
  {
    input: {
      kind: "PLAY_POKEMON",
      meta: { cardName: "Celebi", position: "active" },
      player: "opponent",
      turnNumber: 0,
    },
    kind: "PLAY_POKEMON",
  },
  {
    input: {
      kind: "PLAY_ITEM",
      meta: { cardName: "Ultra Ball" },
      player: "self",
      turnNumber: 3,
    },
    kind: "PLAY_ITEM",
  },
  {
    input: {
      kind: "PLAY_SUPPORTER",
      meta: { cardName: "Ciphermaniac's Codebreaking" },
      player: "self",
      turnNumber: 3,
    },
    kind: "PLAY_SUPPORTER",
  },
  {
    input: {
      kind: "PLAY_STADIUM",
      meta: { cardName: "Academy at Night" },
      player: "self",
      turnNumber: 5,
    },
    kind: "PLAY_STADIUM",
  },
  {
    input: {
      kind: "PLAY_TOOL",
      meta: { cardName: "Lucky Helmet", targetName: "Slowpoke" },
      player: "self",
      turnNumber: 5,
    },
    kind: "PLAY_TOOL",
  },
  {
    input: {
      kind: "ATTACH_ENERGY",
      meta: {
        energyName: "Telepathic Psychic Energy",
        position: "bench",
        targetName: "Slowpoke",
      },
      player: "self",
      turnNumber: 1,
    },
    kind: "ATTACH_ENERGY",
  },
  {
    input: {
      kind: "EVOLVE",
      meta: { fromName: "Slowpoke", position: "bench", toName: "Slowking" },
      player: "self",
      turnNumber: 2,
    },
    kind: "EVOLVE",
  },
  {
    input: {
      kind: "RETREAT",
      meta: { fromName: "Mega Kangaskhan ex" },
      player: "self",
      turnNumber: 1,
    },
    kind: "RETREAT",
  },
  {
    input: {
      kind: "PROMOTE",
      meta: { toName: "Smoochum" },
      player: "self",
      turnNumber: 1,
    },
    kind: "PROMOTE",
  },
  {
    input: {
      kind: "ATTACK",
      meta: {
        attackName: "Seek Inspiration",
        breakdown: [],
        damage: 110,
        targetName: "Celebi",
      },
      player: "self",
      turnNumber: 2,
    },
    kind: "ATTACK",
  },
  {
    input: {
      kind: "USE_ABILITY",
      meta: { abilityName: "Flip the Script", cardName: "Fezandipiti ex" },
      player: "self",
      turnNumber: 4,
    },
    kind: "USE_ABILITY",
  },
  {
    input: {
      kind: "DAMAGE",
      meta: { amount: 110, targetName: "Weedle" },
      player: "opponent",
      turnNumber: 2,
    },
    kind: "DAMAGE",
  },
  {
    input: {
      kind: "KNOCK_OUT",
      meta: { targetName: "Celebi" },
      player: "opponent",
      turnNumber: 2,
    },
    kind: "KNOCK_OUT",
  },
  {
    input: {
      kind: "TAKE_PRIZE",
      meta: { count: 3 },
      player: "self",
      turnNumber: 2,
    },
    kind: "TAKE_PRIZE",
  },
  {
    input: {
      kind: "ADD_TO_HAND",
      meta: { cardName: "Academy at Night", source: "prize" },
      player: "self",
      turnNumber: 2,
    },
    kind: "ADD_TO_HAND",
  },
  {
    input: { kind: "SHUFFLE", meta: {}, player: "self", turnNumber: 3 },
    kind: "SHUFFLE",
  },
  {
    input: {
      kind: "PUT_ON_TOP",
      meta: { cardName: "Kyurem", source: "Academy at Night" },
      player: "self",
      turnNumber: 7,
    },
    kind: "PUT_ON_TOP",
  },
  {
    input: {
      kind: "PUT_ON_BOTTOM",
      meta: { count: 8, source: "Special Red Card" },
      player: "self",
      turnNumber: 4,
    },
    kind: "PUT_ON_BOTTOM",
  },
  {
    input: {
      kind: "RECOVER_TO_HAND",
      meta: {
        cardNames: ["Metagross", "Slowpoke", "Slowking"],
        source: "Lana's Aid",
      },
      player: "self",
      turnNumber: 7,
    },
    kind: "RECOVER_TO_HAND",
  },
  {
    input: {
      kind: "DISCARD_FROM_HAND",
      meta: { cardNames: ["Metagross"], source: "Ultra Ball" },
      player: "self",
      turnNumber: 5,
    },
    kind: "DISCARD_FROM_HAND",
  },
  {
    input: {
      kind: "DISCARD_FROM_POKEMON",
      meta: {
        cardNames: ["Basic Psychic Energy", "Basic Psychic Energy"],
        fromName: "Slowking",
        source: "knock-out",
      },
      player: "self",
      turnNumber: 6,
    },
    kind: "DISCARD_FROM_POKEMON",
  },
  {
    input: {
      kind: "ITEM_ACTIVATED",
      meta: { cardName: "Telepathic Psychic Energy" },
      player: "self",
      turnNumber: 1,
    },
    kind: "ITEM_ACTIVATED",
  },
  {
    input: {
      kind: "TOOL_ACTIVATED",
      meta: { cardName: "Lucky Helmet", targetName: "Slowking" },
      player: "self",
      turnNumber: 6,
    },
    kind: "TOOL_ACTIVATED",
  },
  {
    input: {
      kind: "MENU_CHOICE",
      meta: { choice: "Trifrost", context: "Seek Inspiration" },
      player: "self",
      turnNumber: 2,
    },
    kind: "MENU_CHOICE",
  },
  {
    input: { kind: "WIN", meta: {}, player: "self", turnNumber: 7 },
    kind: "WIN",
  },
  {
    input: { kind: "LOSE", meta: {}, player: "self", turnNumber: 7 },
    kind: "LOSE",
  },
  {
    input: {
      kind: "UNPARSED",
      meta: { raw: "cdierkens did something weird." },
      player: "self",
      turnNumber: 3,
    },
    kind: "UNPARSED",
  },
];

describe("GameLogEntrySchema", () => {
  it.each(fixtures)("decodes $kind", ({ input, kind }) => {
    const decoded = Effect.runSync(Schema.decodeUnknown(GameLogEntrySchema)(input));
    expect(decoded.kind).toBe(kind);
  });

  it("rejects unknown kind", () => {
    const invalid = { kind: "TELEPORT", meta: {}, player: "self", turnNumber: 1 };
    const result = Schema.decodeUnknownEither(GameLogEntrySchema)(invalid);
    expect(result._tag).toBe("Left");
  });

  it("rejects invalid player literal", () => {
    const invalid = {
      kind: "TURN_START",
      meta: {},
      player: "third",
      turnNumber: 1,
    };
    const result = Schema.decodeUnknownEither(GameLogEntrySchema)(invalid);
    expect(result._tag).toBe("Left");
  });

  it("has one fixture per kind constant", () => {
    const fixtureKinds = new Set(fixtures.map((f) => f.kind));
    for (const kind of GAME_LOG_ENTRY_KINDS) {
      expect(fixtureKinds.has(kind)).toBe(true);
    }
    expect(fixtureKinds.size).toBe(GAME_LOG_ENTRY_KINDS.length);
  });
});
