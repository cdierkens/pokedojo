import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import type { GeminiServiceApi } from "../../../summarize/gemini.js";
import type { PassContext } from "../../types.js";
import type { VodAnnotation, VodExtraction } from "../schemas.js";

import { geminiCacheStubs } from "../../../test-helpers/gemini-stubs.js";
import { scenarioPass } from "../pass-scenario.js";
import { buildScenarioPrompt } from "../prompts/scenario.js";
import { DecisionScenarioSchema } from "../schemas.js";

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
  turn_count: 2,
  turns: [
    {
      actions: [
        { detail: "searched 2 basics", kind: "PLAY_ITEM", meta: { cardId: "sv06-161" } },
        { kind: "PLAY_POKEMON", meta: { cardId: "sv06-088" } },
      ],
      board_state_delta: "Dreepy benched",
      player: "Nicholas Moffitt",
      turn_number: 1,
    },
    {
      actions: [
        { kind: "PLAY_SUPPORTER", meta: { cardId: "sv07-091" } },
        { detail: "to Dragapult ex", kind: "ATTACH_ENERGY", meta: { cardId: "sv-energy-psychic", targetId: "sv06-092" } },
      ],
      board_state_delta: "Energy on Dragapult",
      player: "Nicholas Moffitt",
      turn_number: 2,
    },
  ],
};

const sampleAnnotation: VodAnnotation = {
  annotated_at: "2026-05-28T00:00:00Z",
  annotated_turns: [
    {
      actions: [
        { detail: "searched 2 basics", kind: "PLAY_ITEM", meta: { cardId: "sv06-161" } },
        { kind: "PLAY_POKEMON", meta: { cardId: "sv06-088" } },
      ],
      player: "Nicholas Moffitt",
      sequencing_audit: {
        explanation: "Poffin before supporter is correct sequencing",
        rules_applied: ["Sequencing"],
        status: "optimal",
      },
      strategic_notes: "Establishing board before committing supporter",
      turn_number: 1,
    },
  ],
  key_decision_points: [
    {
      context: "Turn 1 with Poffin and Lillie's in hand",
      decision_type: "sequencing",
      difficulty: "intermediate",
      optimal_play: "Play Buddy-Buddy Poffin before Lillie's Clefairy",
      player: "Nicholas Moffitt",
      turn_number: 1,
      why: "Poffin thins the deck before Lillie draws, increasing quality of draws",
    },
  ],
  match_metadata: {
    deck_a: "Dragapult",
    deck_b: "Mega Lucario",
    event: "LA Regionals 2026",
    player_a: "Nicholas Moffitt",
    player_b: "Xavier Phelan",
    stage: "Top 8",
  },
  prompt_hash: "def456",
  row_id: "test:ann:run1",
  run_id: "run1",
  source_item_id: "yt:test-match",
};

const mockLLMResponse = {
  scenarios: [
    {
      choices: [
        {
          detail: "Play Poffin to search basics, thinning the deck before drawing",
          feedback: "Correct! Thinning the deck first improves the quality of Lillie's draws.",
          is_correct: true,
          label: "Play Buddy-Buddy Poffin first",
        },
        {
          detail: "Use Lillie's to draw cards, then play items",
          feedback: "Drawing first means you might draw basics you could have searched, wasting Lillie's potential.",
          is_correct: false,
          label: "Play Lillie's Clefairy first",
        },
        {
          detail: "Attach energy before playing any trainers",
          feedback: "Energy attachment doesn't affect hand size — you should sequence search items before draw supporters.",
          is_correct: false,
          label: "Attach Psychic Energy first",
        },
      ],
      explanation: {
        correct_choice_index: 0,
        dojo_discipline: "Sequencing",
        follow_up_line: "After thinning with Poffin, Lillie draws into higher-quality cards.",
        full_explanation: "Playing search items before draw supporters is fundamental sequencing. Poffin removes basics from the deck, so subsequent draws are more likely to hit trainers and energy.",
      },
      prompt: "It's your first turn piloting Dragapult. You have Buddy-Buddy Poffin and Lillie's Clefairy in hand. What do you play first?",
      setup: {
        board_state_description: "Active: Dreepy (60 HP). Bench: empty. No energy in play.",
        hand_description: "Buddy-Buddy Poffin, Lillie's Clefairy, Psychic Energy, Dreepy, Drakloak",
        narrative: "You're piloting Dragapult ex in the Top 8 of LA Regionals. It's Turn 1 and you need to set up your board efficiently. Your hand has both a search item and a draw supporter — but order matters.",
        prizes_taken: { a: 0, b: 0 },
      },
    },
  ],
};

describe("scenarioPass", () => {
  it("transforms annotation into scenarios with mock LLM", async () => {
    const mockLlm: GeminiServiceApi = {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed(mockLLMResponse),
    };

    const ctx: PassContext = {
      llm: mockLlm,
      params: {},
      passOutputs: { extraction: [sampleExtraction] },
      runId: "test-run-scenario",
    };

    const result = await Effect.runPromise(
      scenarioPass.execute([sampleAnnotation], ctx),
    );

    expect(result).toHaveLength(1);
    expect(result[0].source_item_id).toBe("yt:test-match");
    expect(result[0].run_id).toBe("test-run-scenario");
    expect(result[0].scenario_id).toBe("yt-test-match-turn-1");
    expect(result[0].choices).toHaveLength(3);
    expect(result[0].choices[0].is_correct).toBe(true);
    expect(result[0].setup.narrative).toContain("Dragapult");
    expect(result[0].explanation.dojo_discipline).toBe("Sequencing");
    expect(result[0].difficulty).toBe("intermediate");
    expect(result[0].event_name).toBe("LA Regionals 2026");
    expect(result[0].players.a).toBe("Nicholas Moffitt");
    expect(result[0].decks.a).toBe("Dragapult");
    expect(result[0].turn_number).toBe(1);
  });

  it("skips annotations with no decision points", async () => {
    const mockLlm: GeminiServiceApi = {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed({ scenarios: [] }),
    };

    const annotationNoDPs: VodAnnotation = {
      ...sampleAnnotation,
      key_decision_points: [],
    };

    const ctx: PassContext = {
      llm: mockLlm,
      params: {},
      passOutputs: { extraction: [sampleExtraction] },
      runId: "test-run-no-dp",
    };

    const result = await Effect.runPromise(
      scenarioPass.execute([annotationNoDPs], ctx),
    );

    expect(result).toHaveLength(0);
  });

  it("skips annotations with no matching extraction", async () => {
    const mockLlm: GeminiServiceApi = {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed(mockLLMResponse),
    };

    const ctx: PassContext = {
      llm: mockLlm,
      params: {},
      passOutputs: { extraction: [] },
      runId: "test-run-no-extraction",
    };

    const result = await Effect.runPromise(
      scenarioPass.execute([sampleAnnotation], ctx),
    );

    expect(result).toHaveLength(0);
  });

  it("validates output against DecisionScenarioSchema", () => {
    const scenario = Schema.decodeUnknownSync(DecisionScenarioSchema, {
      onExcessProperty: "ignore",
    })({
      ...mockLLMResponse.scenarios[0],
      decks: { a: "Dragapult", b: "Mega Lucario" },
      difficulty: "intermediate",
      event_name: "LA Regionals 2026",
      generated_at: "2026-05-28T00:00:00Z",
      players: { a: "Nicholas Moffitt", b: "Xavier Phelan" },
      prompt_hash: "xyz789",
      row_id: "test:scenario:run",
      run_id: "run",
      scenario_id: "yt:test:turn-1",
      source_item_id: "yt:test",
      turn_number: 1,
    });
    expect(scenario.choices).toHaveLength(3);
    expect(scenario.explanation.correct_choice_index).toBe(0);
  });
});

describe("buildScenarioPrompt", () => {
  it("includes match context and decision points", () => {
    const prompt = buildScenarioPrompt(sampleExtraction, sampleAnnotation);

    expect(prompt).toContain("LA Regionals 2026");
    expect(prompt).toContain("Nicholas Moffitt");
    expect(prompt).toContain("Dragapult");
    expect(prompt).toContain("Decision Point 1");
    expect(prompt).toContain("sequencing");
    expect(prompt).toContain("Buddy-Buddy Poffin");
  });

  it("formats game turns for board state context", () => {
    const prompt = buildScenarioPrompt(sampleExtraction, sampleAnnotation);

    expect(prompt).toContain("Turn 1 [Nicholas Moffitt]");
    expect(prompt).toContain("PLAY_ITEM: sv06-161");
    expect(prompt).toContain("Board: Dreepy benched");
  });
});
