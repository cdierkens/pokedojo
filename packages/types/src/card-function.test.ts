import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import {
  CARD_FUNCTION_DEFINITIONS,
  CARD_FUNCTION_VERBS,
  CardFunctionEntrySchema,
  CardFunctionsSchema,
  FUNCTION_SOURCES,
  isSourceAllowedForVerb,
  renderTaxonomyPrompt,
} from "./card-function.js";

describe("card-function taxonomy", () => {
  it("defines 17 verbs including snipe", () => {
    expect(CARD_FUNCTION_VERBS).toHaveLength(17);
    expect(CARD_FUNCTION_VERBS).toContain("snipe");
  });

  it("defines 8 sources", () => {
    expect(FUNCTION_SOURCES).toHaveLength(8);
  });

  it("has exactly one definition per verb with valid sources and examples", () => {
    expect(CARD_FUNCTION_DEFINITIONS).toHaveLength(CARD_FUNCTION_VERBS.length);

    const seen = new Set<string>();
    for (const def of CARD_FUNCTION_DEFINITIONS) {
      expect(CARD_FUNCTION_VERBS).toContain(def.verb);
      expect(seen.has(def.verb)).toBe(false);
      seen.add(def.verb);
      expect(def.definition.length).toBeGreaterThan(0);
      expect(def.examples.length).toBeGreaterThan(0);
      for (const source of def.sources) {
        expect(FUNCTION_SOURCES).toContain(source);
      }
    }
  });
});

describe("isSourceAllowedForVerb", () => {
  it("permits a valid source for a verb", () => {
    expect(isSourceAllowedForVerb("gust", "supporter")).toBe(true);
    expect(isSourceAllowedForVerb("snipe", "attack")).toBe(true);
    expect(isSourceAllowedForVerb("draw", "supporter")).toBe(true);
  });

  it("allows attack-sourced gust (Hariyama-style forced switch)", () => {
    expect(isSourceAllowedForVerb("gust", "attack")).toBe(true);
  });

  it("rejects an incoherent source for a verb", () => {
    expect(isSourceAllowedForVerb("gust", "energy")).toBe(false);
    expect(isSourceAllowedForVerb("snipe", "supporter")).toBe(false);
    expect(isSourceAllowedForVerb("draw", "tool")).toBe(false);
    expect(isSourceAllowedForVerb("ramp", "tool")).toBe(false);
  });
});

describe("renderTaxonomyPrompt", () => {
  it("renders every verb's definition", () => {
    const prompt = renderTaxonomyPrompt();
    for (const def of CARD_FUNCTION_DEFINITIONS) {
      expect(prompt).toContain(def.verb);
    }
    expect(prompt).toContain("snipe");
  });

  it("is non-empty and deterministic", () => {
    expect(renderTaxonomyPrompt()).toBe(renderTaxonomyPrompt());
    expect(renderTaxonomyPrompt().length).toBeGreaterThan(0);
  });
});

describe("CardFunctionsSchema", () => {
  it("decodes a valid doc", () => {
    const result = S.decodeUnknownSync(CardFunctionsSchema)({
      cardId: "SSP-076",
      classifiedAt: "2026-08-18T00:00:00Z",
      classifiedBy: "llm",
      entries: [{
        confidence: 0.85,
        function: "accel",
        primary: true,
        scope: "generic",
        source: "supporter",
        strength: 0.9,
        target: "energy",
      }],
      functions: ["accel"],
    });
    expect(result.entries[0].function).toBe("accel");
    expect(result.entries[0].primary).toBe(true);
    expect(result.functions).toEqual(["accel"]);
  });

  it("accepts the snipe verb through the entry schema", () => {
    const result = S.decodeUnknownEither(CardFunctionEntrySchema)({
      confidence: 0.9,
      function: "snipe",
      primary: true,
      scope: "counters",
      source: "attack",
      strength: 0.9,
      target: "opponent-bench-pokemon",
    });
    expect(result._tag).toBe("Right");
  });

  it("rejects an unknown function verb", () => {
    const result = S.decodeUnknownEither(CardFunctionsSchema)({
      cardId: "SSP-076",
      classifiedAt: "2026-08-18T00:00:00Z",
      classifiedBy: "llm",
      entries: [{
        confidence: 0.85,
        function: "not-a-function",
        primary: true,
        scope: null,
        source: "supporter",
        strength: 0.9,
        target: null,
      }],
      functions: [],
    });
    expect(result._tag).toBe("Left");
  });

  it("accepts every seed verb through the entry schema", () => {
    for (const verb of CARD_FUNCTION_VERBS) {
      const result = S.decodeUnknownEither(CardFunctionEntrySchema)({
        confidence: 0.9,
        function: verb,
        primary: true,
        scope: null,
        source: "supporter",
        strength: 0.9,
        target: null,
      });
      expect(result._tag).toBe("Right");
    }
  });
});
