import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { CARD_FUNCTION_VERBS, CardFunctionsSchema, FUNCTION_SOURCES } from "./card-function.js";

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
        function: "accel",
        target: "energy",
        source: "supporter",
        scope: "generic",
        primary: true,
        strength: 0.9,
        confidence: 0.85,
      }],
    });
    expect(result.entries[0].function).toBe("accel");
    expect(result.entries[0].primary).toBe(true);
  });

  it("rejects an unknown function verb", () => {
    const result = S.decodeUnknownEither(CardFunctionsSchema)({
      cardId: "SSP-076",
      classifiedAt: "2026-08-18T00:00:00Z",
      classifiedBy: "llm",
      entries: [{
        function: "not-a-function",
        target: null,
        source: "supporter",
        scope: null,
        primary: true,
        strength: 0.9,
        confidence: 0.85,
      }],
    });
    expect(result._tag).toBe("Left");
  });
});
