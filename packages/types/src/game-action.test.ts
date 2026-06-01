import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  GAME_ACTION_KINDS,
  GAME_EVENT_KINDS,
  GameActionSchema,
  GameEntrySchema,
  GameEventSchema,
  UnclassifiedSchema,
} from "./game-action.js";

// ---------------------------------------------------------------------------
// GameAction round-trips
// ---------------------------------------------------------------------------

describe("GameActionSchema", () => {
  const validActions = [
    { kind: "PLAY_ITEM", meta: { cardId: "sv6-140" } },
    { kind: "PLAY_SUPPORTER", meta: { cardId: "sv5-157" } },
    { kind: "PLAY_STADIUM", meta: { cardId: "sv4-156" } },
    { kind: "PLAY_TOOL", meta: { cardId: "sv6-150", targetId: "sv6-92" } },
    { kind: "PLAY_POKEMON", meta: { cardId: "sv6-72" } },
    { kind: "EVOLVE", meta: { cardId: "sv6-89", targetId: "sv6-72" } },
    { kind: "ATTACH_ENERGY", meta: { cardId: "sv1-258", targetId: "sv6-92" } },
    { kind: "RETREAT", meta: { costPaid: 2 } },
    { kind: "ATTACK", meta: { attackName: "Phantom Dive", damage: 200 } },
    { kind: "ATTACK", meta: { attackName: "Dragon Headbutt" } },
    { kind: "USE_ABILITY", meta: { abilityName: "Recon Directive", cardId: "sv6-89" } },
    { kind: "SWITCH_ACTIVE", meta: { targetId: "sv6-72" } },
    { kind: "TAKE_PRIZE", meta: { count: 2 } },
    { kind: "PASS", meta: {} },
    { kind: "CONCEDE", meta: {} },
  ];

  it.each(validActions)("decodes $kind", (input) => {
    const result = Effect.runSync(Schema.decodeUnknown(GameActionSchema)(input));
    expect(result.kind).toBe(input.kind);
  });

  it("encodes back to the same shape", () => {
    const input = { kind: "ATTACK" as const, meta: { attackName: "Phantom Dive", damage: 200 } };
    const decoded = Schema.decodeUnknownSync(GameActionSchema)(input);
    const encoded = Schema.encodeSync(GameActionSchema)(decoded);
    expect(encoded).toEqual(input);
  });

  it("rejects unknown action kind", () => {
    const invalid = { kind: "FLY_AWAY", meta: {} };
    const result = Schema.decodeUnknownEither(GameActionSchema)(invalid);
    expect(result._tag).toBe("Left");
  });

  it("rejects action with wrong meta shape", () => {
    const invalid = { kind: "ATTACK", meta: { cardId: "sv6-92" } };
    const result = Schema.decodeUnknownEither(GameActionSchema)(invalid);
    expect(result._tag).toBe("Left");
  });
});

// ---------------------------------------------------------------------------
// GameEvent round-trips
// ---------------------------------------------------------------------------

describe("GameEventSchema", () => {
  const validEvents = [
    { kind: "KNOCK_OUT", meta: { source: "Phantom Dive", targetId: "sv6-72" } },
    { kind: "KNOCK_OUT", meta: { targetId: "sv6-72" } },
    { kind: "DRAW_FOR_TURN", meta: { count: 1 } },
    { kind: "COIN_FLIP", meta: { reason: "Going first", result: "heads" } },
    { kind: "MULLIGAN", meta: { player: "p1" } },
    { kind: "SET_UP", meta: {} },
    { kind: "DECK_OUT", meta: { player: "p2" } },
    { kind: "BENCH_OUT", meta: { player: "p1" } },
    { kind: "SPECIAL_CONDITION_CHECK", meta: { condition: "Paralyzed", result: "removed" } },
    { kind: "DAMAGE", meta: { amount: 30, targetId: "sv6-72" } },
    { kind: "DAMAGE", meta: { amount: 60, source: "Curse Blast", targetId: "sv6-72" } },
  ];

  it.each(validEvents)("decodes $kind", (input) => {
    const result = Effect.runSync(Schema.decodeUnknown(GameEventSchema)(input));
    expect(result.kind).toBe(input.kind);
  });

  it("rejects invalid coin flip result", () => {
    const invalid = { kind: "COIN_FLIP", meta: { reason: "test", result: "maybe" } };
    const result = Schema.decodeUnknownEither(GameEventSchema)(invalid);
    expect(result._tag).toBe("Left");
  });
});

// ---------------------------------------------------------------------------
// Unclassified
// ---------------------------------------------------------------------------

describe("UnclassifiedSchema", () => {
  it("decodes raw_description for gap detection", () => {
    const input = { kind: "UNCLASSIFIED", raw_description: "player shuffled deck for some reason" };
    const result = Schema.decodeUnknownSync(UnclassifiedSchema)(input);
    expect(result.raw_description).toBe("player shuffled deck for some reason");
  });
});

// ---------------------------------------------------------------------------
// GameEntry (union of all)
// ---------------------------------------------------------------------------

describe("GameEntrySchema", () => {
  it("accepts a GameAction", () => {
    const input = { kind: "PASS", meta: {} };
    const result = Schema.decodeUnknownSync(GameEntrySchema)(input);
    expect(result.kind).toBe("PASS");
  });

  it("accepts a GameEvent", () => {
    const input = { kind: "DRAW_FOR_TURN", meta: { count: 1 } };
    const result = Schema.decodeUnknownSync(GameEntrySchema)(input);
    expect(result.kind).toBe("DRAW_FOR_TURN");
  });

  it("accepts UNCLASSIFIED", () => {
    const input = { kind: "UNCLASSIFIED", raw_description: "unknown thing happened" };
    const result = Schema.decodeUnknownSync(GameEntrySchema)(input);
    expect(result.kind).toBe("UNCLASSIFIED");
  });

  it("rejects completely invalid data", () => {
    const result = Schema.decodeUnknownEither(GameEntrySchema)({ kind: "NOPE" });
    expect(result._tag).toBe("Left");
  });
});

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

describe("Kind constants", () => {
  it("has 15 action kinds", () => {
    expect(GAME_ACTION_KINDS).toHaveLength(15);
  });

  it("has 9 event kinds", () => {
    expect(GAME_EVENT_KINDS).toHaveLength(9);
  });
});
