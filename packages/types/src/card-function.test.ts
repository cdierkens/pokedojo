import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { CARD_FUNCTION_VERBS, CardFunctionEntrySchema, CardFunctionsSchema, FUNCTION_SOURCES } from "./card-function.js";

describe("card-function taxonomy", () => {
  it("defines 16 seed verbs", () => {
    expect(CARD_FUNCTION_VERBS).toHaveLength(16);
  });

  it("defines 8 sources", () => {
    expect(FUNCTION_SOURCES).toHaveLength(8);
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
