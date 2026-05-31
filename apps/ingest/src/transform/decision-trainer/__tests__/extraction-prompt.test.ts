import { describe, expect, it } from "vitest";

import { buildExtractionPrompt, EXTRACTION_SYSTEM_PROMPT } from "../prompts/extraction.js";

describe("Extraction prompt", () => {
  describe("system prompt", () => {
    it("references the game action taxonomy kinds", () => {
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("PLAY_ITEM");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("PLAY_SUPPORTER");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("ATTACH_ENERGY");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("ATTACK");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("USE_ABILITY");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("EVOLVE");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("SWITCH_ACTIVE");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("TAKE_PRIZE");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("CONCEDE");
    });

    it("references game event kinds", () => {
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("KNOCK_OUT");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("DRAW_FOR_TURN");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("COIN_FLIP");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("DAMAGE");
    });

    it("documents UNCLASSIFIED as a fallback with raw_description", () => {
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("UNCLASSIFIED");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("raw_description");
    });

    it("instructs the LLM to use cardId from decklists in context", () => {
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("cardId");
      expect(EXTRACTION_SYSTEM_PROMPT).toContain("decklist");
    });

    it("documents the kind+meta action shape", () => {
      expect(EXTRACTION_SYSTEM_PROMPT).toContain('"kind"');
      expect(EXTRACTION_SYSTEM_PROMPT).toContain('"meta"');
    });

    it("does NOT reference the old action_type literals", () => {
      expect(EXTRACTION_SYSTEM_PROMPT).not.toContain('"play_card"');
      expect(EXTRACTION_SYSTEM_PROMPT).not.toContain('"search_deck"');
      expect(EXTRACTION_SYSTEM_PROMPT).not.toContain('"bench"');
      expect(EXTRACTION_SYSTEM_PROMPT).not.toContain('"promote"');
    });
  });

  describe("buildExtractionPrompt", () => {
    it("includes the transcript text", () => {
      const prompt = buildExtractionPrompt("Turn 1: Moffitt plays Nest Ball...");
      expect(prompt).toContain("Turn 1: Moffitt plays Nest Ball...");
      expect(prompt).toContain("transcript");
    });

    it("references decklists from context (not embedded)", () => {
      const prompt = buildExtractionPrompt("some transcript");
      expect(prompt).toContain("cardId");
      expect(prompt).toContain("decklists");
    });

    it("specifies the kind+meta output shape", () => {
      const prompt = buildExtractionPrompt("some transcript");
      expect(prompt).toContain('"kind"');
      expect(prompt).toContain('"meta"');
    });
  });
});
