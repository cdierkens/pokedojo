import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { GlossaryDocSchema } from "./glossary-doc.js";

const validDoc = {
  aliases: ["gust", "gusted", "gusting"],
  categories: ["mechanic", "slang"],
  confidence: "verified",
  contentMode: "plain",
  createdAt: "2026-06-02T00:00:00Z",
  definedBy: "community",
  definition: "Forcing an opponent's benched Pokémon into the active position.",
  frequency: 42,
  id: "gusting",
  lastRefinedAt: "2026-06-02T12:00:00Z",
  name: "Gusting",
  related: ["bench-snipe"],
  sourceRefs: [
    {
      contentType: "article",
      excerpt: "The player gusted up the Pidgeot.",
      retrievedAt: "2026-06-01T00:00:00Z",
      source: "pokebeach",
      url: "https://pokebeach.com/article/1",
    },
  ],
  usageContexts: ["He gusted up the Pidgeot to take the last two prizes."],
  weight: 0.85,
};

describe("GlossaryDocSchema", () => {
  const decode = S.decodeUnknownSync(GlossaryDocSchema, { onExcessProperty: "ignore" });

  it("decodes a valid full document", () => {
    const result = decode(validDoc);
    expect(result.id).toBe("gusting");
    expect(result.categories).toEqual(["mechanic", "slang"]);
    expect(result.confidence).toBe("verified");
    expect(result.contentMode).toBe("plain");
  });

  it("decodes with optional fields omitted", () => {
    const minimal = {
      aliases: [],
      categories: ["mechanic"],
      confidence: "extracted",
      contentMode: "plain",
      createdAt: "2026-06-02T00:00:00Z",
      definition: "A test.",
      frequency: 1,
      id: "test-term",
      lastRefinedAt: "2026-06-02T00:00:00Z",
      name: "Test Term",
      related: [],
      sourceRefs: [],
      usageContexts: [],
      weight: 0.1,
    };
    const result = decode(minimal);
    expect(result.definedBy).toBeUndefined();
    expect(result.discipline).toBeUndefined();
    expect(result.suggestedAliases).toBeUndefined();
    expect(result.reviewStatus).toBeUndefined();
  });

  it("rejects invalid confidence value", () => {
    expect(() => decode({ ...validDoc, confidence: "invalid" })).toThrow();
  });

  it("rejects invalid category value", () => {
    expect(() => decode({ ...validDoc, categories: ["bogus"] })).toThrow();
  });

  it("rejects the retired card-verb category", () => {
    expect(() => decode({ ...validDoc, categories: ["card-verb"] })).toThrow();
  });

  it("accepts mdxOverlay contentMode with discipline", () => {
    const withOverlay = {
      ...validDoc,
      contentMode: "mdxOverlay",
      discipline: "Strategy",
    };
    const result = decode(withOverlay);
    expect(result.contentMode).toBe("mdxOverlay");
    expect(result.discipline).toBe("Strategy");
  });
});
