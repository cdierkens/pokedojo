import { describe, expect, it } from "vitest";

import type { VodExtraction } from "../schemas.js";

import { ANNOTATION_SYSTEM_PROMPT, buildAnnotationPrompt } from "../prompts/annotation.js";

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
  source_item_id: "test",
  turn_count: 2,
  turns: [
    {
      actions: [
        { kind: "PLAY_STADIUM", meta: { cardId: "sv06-091" } },
        { detail: "to Munkidori", kind: "ATTACH_ENERGY", meta: { cardId: "sv-energy-psychic", targetId: "sv07-063" } },
      ],
      board_state_delta: "Risky Ruins damages own bench",
      player: "Nicholas Moffitt",
      turn_number: 1,
    },
    {
      actions: [
        { kind: "USE_ABILITY", meta: { abilityName: "Lunar Cycle", cardId: "sv04-091" } },
        { detail: "to Riolu", kind: "ATTACH_ENERGY", meta: { cardId: "sv-energy-fighting", targetId: "sv06-075" } },
      ],
      player: "Xavier Phelan",
      turn_number: 2,
    },
  ],
};

describe("annotation prompt", () => {
  it("includes Dojo Disciplines in system prompt", () => {
    expect(ANNOTATION_SYSTEM_PROMPT).toContain("Sequencing");
    expect(ANNOTATION_SYSTEM_PROMPT).toContain("Fail Search");
    expect(ANNOTATION_SYSTEM_PROMPT).toContain("Prize Mapping");
    expect(ANNOTATION_SYSTEM_PROMPT).toContain("Check-Step KO");
    expect(ANNOTATION_SYSTEM_PROMPT).toContain("Uptrading");
  });

  it("builds prompt with match metadata and turn data", () => {
    const prompt = buildAnnotationPrompt(sampleExtraction);
    expect(prompt).toContain("Nicholas Moffitt (Dragapult) vs Xavier Phelan (Mega Lucario)");
    expect(prompt).toContain("LA Regionals 2026");
    expect(prompt).toContain("Risky Ruins");
    expect(prompt).toContain("Lunar Cycle");
  });
});
