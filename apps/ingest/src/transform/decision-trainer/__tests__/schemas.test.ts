import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { ExtractedActionSchema, TurnSchema, VodExtractionSchema } from "../schemas.js";

describe("ExtractedActionSchema", () => {
  it("accepts a PLAY_ITEM action with cardId meta", () => {
    const raw = {
      kind: "PLAY_ITEM",
      meta: { cardId: "sv06-091" },
    };
    const result = Schema.decodeUnknownSync(ExtractedActionSchema)(raw);
    expect(result.kind).toBe("PLAY_ITEM");
    expect(result.meta).toEqual({ cardId: "sv06-091" });
  });

  it("accepts ATTACH_ENERGY with cardId and targetId", () => {
    const raw = {
      kind: "ATTACH_ENERGY",
      meta: { cardId: "sv04-096", targetId: "sv06-091" },
    };
    const result = Schema.decodeUnknownSync(ExtractedActionSchema)(raw);
    expect(result.kind).toBe("ATTACH_ENERGY");
  });

  it("accepts ATTACK with attackName and damage", () => {
    const raw = {
      kind: "ATTACK",
      meta: { attackName: "Phantom Dive", damage: 200 },
    };
    const result = Schema.decodeUnknownSync(ExtractedActionSchema)(raw);
    expect(result.kind).toBe("ATTACK");
  });

  it("accepts USE_ABILITY with abilityName and cardId", () => {
    const raw = {
      kind: "USE_ABILITY",
      meta: { abilityName: "Concealed Cards", cardId: "sv04-076" },
    };
    const result = Schema.decodeUnknownSync(ExtractedActionSchema)(raw);
    expect(result.kind).toBe("USE_ABILITY");
  });

  it("accepts UNCLASSIFIED with raw_description", () => {
    const raw = {
      kind: "UNCLASSIFIED",
      raw_description: "Player shuffles hand into deck due to Iono",
    };
    const result = Schema.decodeUnknownSync(ExtractedActionSchema)(raw);
    expect(result.kind).toBe("UNCLASSIFIED");
    expect(result.raw_description).toBe("Player shuffles hand into deck due to Iono");
  });

  it("accepts game events like KNOCK_OUT", () => {
    const raw = {
      kind: "KNOCK_OUT",
      meta: { source: "Phantom Dive", targetId: "sv06-091" },
    };
    const result = Schema.decodeUnknownSync(ExtractedActionSchema)(raw);
    expect(result.kind).toBe("KNOCK_OUT");
  });

  it("accepts detail field for search/discard context", () => {
    const raw = {
      detail: "searched for Dreepy and Rare Candy",
      kind: "PLAY_ITEM",
      meta: { cardId: "sv01-181" },
    };
    const result = Schema.decodeUnknownSync(ExtractedActionSchema)(raw);
    expect(result.detail).toBe("searched for Dreepy and Rare Candy");
  });

  it("accepts PASS with empty meta", () => {
    const raw = { kind: "PASS", meta: {} };
    const result = Schema.decodeUnknownSync(ExtractedActionSchema)(raw);
    expect(result.kind).toBe("PASS");
  });

  it("accepts unknown kinds leniently (for normalization later)", () => {
    const raw = { kind: "PLAY_CARD", meta: { cardId: "sv01-001" } };
    // Should NOT throw — lenient schema accepts any string kind
    const result = Schema.decodeUnknownSync(ExtractedActionSchema)(raw);
    expect(result.kind).toBe("PLAY_CARD");
  });
});

describe("TurnSchema with new actions", () => {
  it("decodes a turn with taxonomy-based actions", () => {
    const raw = {
      actions: [
        { detail: "searched for Dreepy", kind: "PLAY_ITEM", meta: { cardId: "sv01-181" } },
        { kind: "PLAY_POKEMON", meta: { cardId: "sv06-088" } },
        { kind: "ATTACH_ENERGY", meta: { cardId: "sv-energy-psychic", targetId: "sv06-088" } },
        { kind: "ATTACK", meta: { attackName: "Phantom Dive", damage: 200 } },
      ],
      player: "Moffitt",
      turn_number: 3,
    };
    const result = Schema.decodeUnknownSync(TurnSchema)(raw);
    expect(result.actions).toHaveLength(4);
    expect(result.actions[0].kind).toBe("PLAY_ITEM");
    expect(result.actions[3].kind).toBe("ATTACK");
  });
});

describe("VodExtractionSchema with new taxonomy", () => {
  it("decodes a full extraction with kind+meta actions", () => {
    const raw = {
      extracted_at: "2026-05-31T10:00:00Z",
      match_metadata: {
        deck_a: "Dragapult ex",
        deck_b: "Charizard ex",
        event: "LA Regionals 2026",
        player_a: "Moffitt",
        player_b: "Phelan",
        stage: "Top 8",
      },
      prompt_hash: "abc123",
      row_id: "yt:abc:run-001",
      run_id: "run-001",
      source_item_id: "yt:abc",
      turn_count: 1,
      turns: [
        {
          actions: [
            { kind: "PLAY_ITEM", meta: { cardId: "sv01-181" } },
            { kind: "PLAY_POKEMON", meta: { cardId: "sv06-088" } },
          ],
          player: "Moffitt",
          turn_number: 1,
        },
      ],
    };

    const result = Schema.decodeUnknownSync(VodExtractionSchema)(raw);
    expect(result.turns[0].actions[0].kind).toBe("PLAY_ITEM");
    expect(result.turns[0].actions[1].kind).toBe("PLAY_POKEMON");
  });
});
