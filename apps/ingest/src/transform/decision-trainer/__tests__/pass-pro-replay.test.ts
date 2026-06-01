import { ProReplayScenarioSchema } from "@pokedojo/types";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import type { GeminiServiceApi } from "../../../summarize/gemini.js";
import type { PassContext } from "../../types.js";
import type { VodAnnotation, VodExtraction } from "../schemas.js";

import { geminiCacheStubs } from "../../../test-helpers/gemini-stubs.js";
import { proReplayPass } from "../pass-pro-replay.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const sampleExtraction: VodExtraction = {
  extracted_at: "2026-05-28T00:00:00Z",
  match_metadata: {
    deck_a: "Dragapult",
    deck_b: "Mega Lucario",
    event: "LA Regionals 2026",
    player_a: "Nicholas Moffitt",
    player_b: "Xavier Phelan",
    stage: "Top 8",
    winner: "Nicholas Moffitt",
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
      why: "Poffin thins the deck before Lillie draws",
    },
  ],
  match_metadata: {
    deck_a: "Dragapult",
    deck_b: "Mega Lucario",
    event: "LA Regionals 2026",
    player_a: "Nicholas Moffitt",
    player_b: "Xavier Phelan",
    stage: "Top 8",
    winner: "Nicholas Moffitt",
  },
  prompt_hash: "def456",
  row_id: "test:ann:run1",
  run_id: "run1",
  source_item_id: "yt:test-match",
};

// Mock LLM response matching ProReplayScenario shape
const mockLLMResponse = {
  scenarios: [
    {
      actions: [
        {
          actionIndex: 0,
          boardAfter: {
            active: { cardId: "sv6-92", name: "Dreepy" },
            bench: [{ cardId: "sv6-92", name: "Dreepy" }],
            deckCount: 52,
            discard: [],
            energyAttached: [],
            hand: [
              { cardId: "sv7-91", name: "Lillie's Clefairy" },
              { cardId: "sv4-89", name: "Psychic Energy" },
              { cardId: "sv6-93", name: "Drakloak" },
            ],
            prizes: 6,
            stadium: null,
          },
          correctAction: { cardId: "sv6-161", detail: "Search 2 basics", type: "PLAY_ITEM" },
          difficulty: "intermediate",
          explanation: {
            alternatives: [
              {
                action: { cardId: "sv7-91", type: "PLAY_SUPPORTER" },
                reasoning: "Drawing before searching wastes draws on basics still in deck",
              },
            ],
            why: "Search items before draw supporters thin the deck, improving draw quality",
          },
        },
      ],
      decklists: {
        opponent: [{ cardId: "sv5-108", name: "Mega Lucario ex" }],
        player: [{ cardId: "sv6-92", name: "Dreepy" }],
      },
      description: "Turn 1 setup: optimal sequencing of search and draw",
      difficulty: "intermediate",
      initialBoard: {
        opponent: {
          active: { cardId: "sv5-108", name: "Mega Lucario ex" },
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
          active: { cardId: "sv6-92", name: "Dreepy" },
          bench: [],
          deckCount: 53,
          discard: [],
          energyAttached: [],
          hand: [
            { cardId: "sv6-161", name: "Buddy-Buddy Poffin" },
            { cardId: "sv7-91", name: "Lillie's Clefairy" },
            { cardId: "sv4-89", name: "Psychic Energy" },
            { cardId: "sv6-92", name: "Dreepy" },
            { cardId: "sv6-93", name: "Drakloak" },
          ],
          prizes: 6,
          stadium: null,
        },
      },
      sourceMatch: {
        deckA: "Dragapult",
        deckB: "Mega Lucario",
        eventName: "LA Regionals 2026",
        playerA: "Nicholas Moffitt",
        playerB: "Xavier Phelan",
        stage: "Top 8",
        winner: "Nicholas Moffitt",
      },
      title: "Turn 1: Sequencing search before draw",
      turnNumber: 1,
      winnerSide: "a",
    },
  ],
};

const sampleDecklists = {
  playerA: [
    { cardId: "sv6-92", name: "Dreepy" },
    { cardId: "sv6-161", name: "Buddy-Buddy Poffin" },
  ],
  playerB: [{ cardId: "sv5-108", name: "Mega Lucario ex" }],
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("proReplayPass", () => {
  it("has correct pass metadata", () => {
    expect(proReplayPass.name).toBe("pro-replay");
    expect(proReplayPass.outputTable).toBe("pro_replay_scenarios");
  });

  it("transforms annotation + extraction into ProReplayScenario with mock LLM", async () => {
    const mockLlm: GeminiServiceApi = {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed(mockLLMResponse),
    };

    const ctx: PassContext = {
      decklists: sampleDecklists,
      llm: mockLlm,
      params: {},
      passOutputs: { extraction: [sampleExtraction] },
      runId: "test-run-pro-replay",
    };

    const result = await Effect.runPromise(
      proReplayPass.execute([sampleAnnotation], ctx),
    );

    expect(result).toHaveLength(1);

    const scenario = result[0];
    // Validate against the published schema
    const decoded = Schema.decodeUnknownEither(ProReplayScenarioSchema, {
      onExcessProperty: "ignore",
    })(scenario);
    expect(decoded._tag).toBe("Right");

    // Check key fields
    expect(scenario.gymSlug).toBe("play-like-a-pro");
    expect(scenario.winnerSide).toBe("a");
    expect(scenario.sourceMatch.winner).toBe("Nicholas Moffitt");
    expect(scenario.actions).toHaveLength(1);
    expect(scenario.actions[0].correctAction.type).toBe("PLAY_ITEM");
  });

  it("skips annotations without key_decision_points", async () => {
    const emptyAnnotation: VodAnnotation = {
      ...sampleAnnotation,
      key_decision_points: [],
    };

    const mockLlm: GeminiServiceApi = {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed(mockLLMResponse),
    };

    const ctx: PassContext = {
      decklists: sampleDecklists,
      llm: mockLlm,
      params: {},
      passOutputs: { extraction: [sampleExtraction] },
      runId: "test-run-skip",
    };

    const result = await Effect.runPromise(
      proReplayPass.execute([emptyAnnotation], ctx),
    );

    expect(result).toHaveLength(0);
  });

  it("accepts boardAfter.active as null (post-KO state)", () => {
    const postKOBoard = {
      active: null,
      bench: [{ cardId: "sv6-92", name: "Dreepy" }],
      deckCount: 45,
      discard: [{ cardId: "sv6-93", name: "Drakloak" }],
      energyAttached: [],
      hand: [],
      prizes: 4,
      stadium: null,
    };

    const scenario = {
      actions: [
        {
          actionIndex: 0,
          boardAfter: postKOBoard,
          correctAction: { cardId: "sv6-92", detail: "Promote Dreepy", type: "SWITCH_ACTIVE" },
          difficulty: "beginner",
          explanation: {
            alternatives: [],
            why: "Only bench option available after KO",
          },
        },
      ],
      decklists: {
        opponent: [{ cardId: "sv5-108", name: "Mega Lucario ex" }],
        player: [{ cardId: "sv6-92", name: "Dreepy" }],
      },
      description: "Post-KO promotion decision",
      difficulty: "beginner",
      generatedAt: "2026-05-31T00:00:00Z",
      gymSlug: "play-like-a-pro",
      initialBoard: {
        opponent: {
          active: { cardId: "sv5-108", name: "Mega Lucario ex" },
          bench: [],
          deckCount: 50,
          discard: [],
          energyAttached: [],
          hand: [],
          prizes: 4,
          stadium: null,
        },
        opponentHandCount: 5,
        player: postKOBoard,
      },
      runId: "test-run-ko",
      slug: "post-ko-promotion",
      sourceItemId: "test-item",
      sourceMatch: {
        deckA: "Dragapult ex",
        deckB: "Lucario ex",
        eventName: "LA Regionals 2026",
        playerA: "Nicholas Moffitt",
        playerB: "Ian Phelan",
        stage: "Top 8",
        winner: "Nicholas Moffitt",
      },
      title: "Post-KO Promotion",
      turnNumber: 8,
      winnerSide: "a",
    };

    const decoded = Schema.decodeUnknownEither(ProReplayScenarioSchema, {
      onExcessProperty: "ignore",
    })(scenario);
    expect(decoded._tag).toBe("Right");
  });

  it("skips when no matching extraction found", async () => {
    const mockLlm: GeminiServiceApi = {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed(mockLLMResponse),
    };

    const ctx: PassContext = {
      decklists: sampleDecklists,
      llm: mockLlm,
      params: {},
      passOutputs: { extraction: [] },
      runId: "test-run-no-extraction",
    };

    const result = await Effect.runPromise(
      proReplayPass.execute([sampleAnnotation], ctx),
    );

    expect(result).toHaveLength(0);
  });
});
