import { describe, expect, it } from "vitest";

import { buildExtractionPrompt, EXTRACTION_SYSTEM_PROMPT } from "../prompts/extraction.js";

describe("Extraction prompt", () => {
  it("system prompt references structured output", () => {
    expect(EXTRACTION_SYSTEM_PROMPT).toContain("JSON");
    expect(EXTRACTION_SYSTEM_PROMPT).toContain("turn_number");
  });

  it("buildExtractionPrompt includes the transcript text", () => {
    const prompt = buildExtractionPrompt("Turn 1: Moffitt plays Nest Ball...");
    expect(prompt).toContain("Turn 1: Moffitt plays Nest Ball...");
    expect(prompt).toContain("transcript");
  });
});
