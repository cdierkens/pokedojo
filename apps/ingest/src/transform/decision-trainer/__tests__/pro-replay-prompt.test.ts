import { describe, expect, it } from "vitest";

import type { VodAnnotation, VodExtraction } from "../schemas.js";

import { buildProReplayPrompt, PRO_REPLAY_SYSTEM_PROMPT } from "../prompts/pro-replay.js";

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
  turn_count: 1,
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
        explanation: "Poffin before supporter is correct",
        rules_applied: ["Sequencing"],
        status: "optimal",
      },
      strategic_notes: "Search before draw",
      turn_number: 1,
    },
  ],
  key_decision_points: [
    {
      context: "Turn 1 setup",
      decision_type: "sequencing",
      difficulty: "intermediate",
      optimal_play: "Play Poffin first",
      player: "Nicholas Moffitt",
      turn_number: 1,
      why: "Thinning before draw",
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

const sampleDecklists = {
  playerA: [
    { cardId: "sv6-92", name: "Dreepy" },
    { cardId: "sv6-161", name: "Buddy-Buddy Poffin" },
  ],
  playerB: [{ cardId: "sv5-108", name: "Mega Lucario ex" }],
};

describe("Pro-replay prompt", () => {
  it("system prompt references ProReplayScenario output format", () => {
    expect(PRO_REPLAY_SYSTEM_PROMPT).toContain("JSON");
    expect(PRO_REPLAY_SYSTEM_PROMPT).toContain("actions");
    expect(PRO_REPLAY_SYSTEM_PROMPT).toContain("initialBoard");
    expect(PRO_REPLAY_SYSTEM_PROMPT).toContain("winnerSide");
  });

  it("system prompt references action event types", () => {
    expect(PRO_REPLAY_SYSTEM_PROMPT).toContain("PLAY_ITEM");
    expect(PRO_REPLAY_SYSTEM_PROMPT).toContain("ATTACH_ENERGY");
    expect(PRO_REPLAY_SYSTEM_PROMPT).toContain("ATTACK");
  });

  it("buildProReplayPrompt includes extraction turns", () => {
    const prompt = buildProReplayPrompt(sampleExtraction, sampleAnnotation, sampleDecklists);
    expect(prompt).toContain("Buddy-Buddy Poffin");
    expect(prompt).toContain("turn_number");
  });

  it("buildProReplayPrompt includes annotation decision points", () => {
    const prompt = buildProReplayPrompt(sampleExtraction, sampleAnnotation, sampleDecklists);
    expect(prompt).toContain("key_decision_points");
    expect(prompt).toContain("sequencing");
  });

  it("buildProReplayPrompt includes decklists", () => {
    const prompt = buildProReplayPrompt(sampleExtraction, sampleAnnotation, sampleDecklists);
    expect(prompt).toContain("sv6-92");
    expect(prompt).toContain("Dreepy");
  });

  it("buildProReplayPrompt includes winner info", () => {
    const prompt = buildProReplayPrompt(sampleExtraction, sampleAnnotation, sampleDecklists);
    expect(prompt).toContain("Nicholas Moffitt");
    expect(prompt).toContain("winner");
  });
});
