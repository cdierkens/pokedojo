import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { GlossaryExtractionResponseSchema } from "../schemas.js";

describe("GlossaryExtractionResponseSchema", () => {
  it("decodes a valid LLM response with multiple terms", () => {
    const raw = {
      terms: [
        {
          aliases: ["gust", "gusted"],
          category: "mechanic",
          definition: "Forcing opponent's benched Pokémon active",
          term: "gusting",
          usageContext: "He gusted up the Pidgeot for the KO",
        },
        {
          aliases: ["donked"],
          category: "slang",
          definition: "Winning on the first turn before opponent plays",
          term: "donk",
          usageContext: "Got donked by Roaring Moon turn 1",
        },
      ],
    };

    const result = Schema.decodeUnknownSync(GlossaryExtractionResponseSchema)(raw);
    expect(result.terms).toHaveLength(2);
    expect(result.terms[0].term).toBe("gusting");
    expect(result.terms[0].category).toBe("mechanic");
  });

  it("decodes response with empty terms array", () => {
    const raw = { terms: [] };
    const result = Schema.decodeUnknownSync(GlossaryExtractionResponseSchema)(raw);
    expect(result.terms).toHaveLength(0);
  });

  it("rejects response missing terms field", () => {
    expect(() =>
      Schema.decodeUnknownSync(GlossaryExtractionResponseSchema)({ foo: "bar" }),
    ).toThrow();
  });

  it("rejects invalid category value", () => {
    const raw = {
      terms: [
        {
          aliases: [],
          category: "invalid-cat",
          definition: "test",
          term: "test",
          usageContext: "test",
        },
      ],
    };
    expect(() =>
      Schema.decodeUnknownSync(GlossaryExtractionResponseSchema)(raw),
    ).toThrow();
  });

  it("rejects the retired card-verb category", () => {
    const raw = {
      terms: [
        {
          aliases: [],
          category: "card-verb",
          definition: "test",
          term: "ionod",
          usageContext: "got iono'd",
        },
      ],
    };
    expect(() =>
      Schema.decodeUnknownSync(GlossaryExtractionResponseSchema)(raw),
    ).toThrow();
  });
});
