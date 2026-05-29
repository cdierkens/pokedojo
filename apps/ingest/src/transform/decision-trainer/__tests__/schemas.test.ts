import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { VodExtractionSchema } from "../schemas.js";

describe("VodExtraction schema", () => {
  it("decodes a valid extraction", () => {
    const raw = {
      extracted_at: "2026-05-27T10:00:00Z",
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
            { action_type: "play_card", card_name: "Nest Ball" },
          ],
          player: "Moffitt",
          turn_number: 1,
        },
      ],
    };

    const result = Schema.decodeUnknownSync(VodExtractionSchema)(raw);
    expect(result.match_metadata.player_a).toBe("Moffitt");
    expect(result.turns).toHaveLength(1);
  });

  it("accepts actions with missing card_name (not visible in VOD)", () => {
    const raw = {
      extracted_at: "2026-05-27T10:00:00Z",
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
            { action_type: "draw", card_name: null },
            { action_type: "draw" },
            { action_type: "play_card", card_name: "Nest Ball" },
          ],
          player: "Moffitt",
          turn_number: 1,
        },
      ],
    };

    const result = Schema.decodeUnknownSync(VodExtractionSchema)(raw);
    // null = LLM explicitly said unknown; undefined = field omitted
    expect(result.turns[0].actions[0].card_name).toBeNull();
    expect(result.turns[0].actions[1].card_name).toBeUndefined();
    expect(result.turns[0].actions[2].card_name).toBe("Nest Ball");
  });

  it("rejects missing required fields", () => {
    expect(() =>
      Schema.decodeUnknownSync(VodExtractionSchema)({ foo: "bar" }),
    ).toThrow();
  });
});
