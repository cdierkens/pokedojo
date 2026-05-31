import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import type { GeminiServiceApi } from "../../../summarize/gemini.js";
import type { PassContext } from "../../types.js";
import type { VodExtraction } from "../schemas.js";

import { geminiCacheStubs } from "../../../test-helpers/gemini-stubs.js";
import { annotationPass } from "../pass-annotation.js";
import { VodAnnotationSchema } from "../schemas.js";

const sampleExtraction: VodExtraction = {
  extracted_at: "2026-05-28T00:00:00Z",
  match_metadata: {
    deck_a: "Dragapult",
    deck_b: "Mega Lucario",
    event: "LA Regionals 2026",
    player_a: "Nicholas Moffitt",
    player_b: "Xavier Phelan",
    stage: "Top 8",
  },
  prompt_hash: "abc123",
  row_id: "test:run1",
  run_id: "run1",
  source_item_id: "yt:test-match",
  turn_count: 1,
  turns: [
    {
      actions: [
        { kind: "PLAY_STADIUM", meta: { cardId: "sv06-091" } },
        { kind: "ATTACH_ENERGY", meta: { cardId: "sv-energy-psychic", targetId: "sv06-088" }, detail: "to Dreepy" },
      ],
      board_state_delta: "Risky Ruins places damage",
      player: "Nicholas Moffitt",
      turn_number: 1,
    },
  ],
};

const mockLLMResponse = {
  annotated_turns: [
    {
      actions: [
        { kind: "PLAY_STADIUM", meta: { cardId: "sv06-091" } },
        { kind: "ATTACH_ENERGY", meta: { cardId: "sv-energy-psychic", targetId: "sv06-088" }, detail: "to Dreepy" },
      ],
      player: "Nicholas Moffitt",
      sequencing_audit: {
        explanation: "Playing stadium before energy is correct — stadium has no draw prerequisite",
        rules_applied: ["Sequencing"],
        status: "optimal",
      },
      strategic_notes: "Risky Ruins enables Dragapult's damage spread strategy from turn 1",
      turn_number: 1,
    },
  ],
  key_decision_points: [
    {
      context: "Turn 1 stadium choice with multiple basics on bench",
      decision_type: "tempo",
      difficulty: "intermediate",
      optimal_play: "Play Risky Ruins immediately to start accumulating damage counters",
      player: "Nicholas Moffitt",
      turn_number: 1,
      why: "Early Risky Ruins maximizes the number of turns damage accumulates, accelerating the Dragapult strategy",
    },
  ],
};

describe("annotationPass", () => {
  it("transforms extraction into annotation with mock LLM", async () => {
    const mockLlm: GeminiServiceApi = {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed(mockLLMResponse),
    };

    const ctx: PassContext = {
      llm: mockLlm,
      params: {},
      passOutputs: {},
      runId: "test-run-annotation",
    };

    const result = await Effect.runPromise(
      annotationPass.execute([sampleExtraction], ctx),
    );

    expect(result).toHaveLength(1);
    expect(result[0].source_item_id).toBe("yt:test-match");
    expect(result[0].run_id).toBe("test-run-annotation");
    expect(result[0].match_metadata.player_a).toBe("Nicholas Moffitt");
    expect(result[0].annotated_turns).toHaveLength(1);
    expect(result[0].annotated_turns[0].sequencing_audit.status).toBe("optimal");
    expect(result[0].key_decision_points).toHaveLength(1);
    expect(result[0].key_decision_points[0].decision_type).toBe("tempo");
  });

  it("validates output against VodAnnotationSchema", () => {
    const decoded = Schema.decodeUnknownSync(
      VodAnnotationSchema,
      { onExcessProperty: "ignore" },
    )({
      annotated_at: "2026-05-28T00:00:00Z",
      annotated_turns: mockLLMResponse.annotated_turns,
      key_decision_points: mockLLMResponse.key_decision_points,
      match_metadata: sampleExtraction.match_metadata,
      prompt_hash: "abc",
      row_id: "test:ann:run",
      run_id: "run",
      source_item_id: "test",
    });
    expect(decoded.annotated_turns[0].sequencing_audit.status).toBe("optimal");
    expect(decoded.key_decision_points[0].difficulty).toBe("intermediate");
  });
});
