import { describe, it, expect } from "vitest";
import { Effect, Schema } from "effect";
import { GlossaryTermSchema } from "./glossary.js";

const validTerm = {
  id: "term-001",
  name: "Mulligan",
  category: "Game Rules",
  aliases: ["Redraw", "Starting Over"],
  related: ["starting-hand", "setup"],
  definition: "When a player has no Basic Pokémon in their opening hand, they reveal their hand, shuffle it back into their deck, and draw a new hand.",
  frequency: 42,
  sourceRefs: [{ source: "TCGdex", url: "https://example.com", retrievedAt: "2025-01-01T00:00:00Z" }],
  examples: ["Player drew 7 cards and had no Basics, so they mulliganed."],
  weight: 0.85,
};

describe("GlossaryTermSchema", () => {
  it("decodes a valid glossary term", () => {
    const result = Effect.runSync(Schema.decodeUnknown(GlossaryTermSchema)(validTerm));
    expect(result.id).toBe("term-001");
    expect(result.name).toBe("Mulligan");
    expect(result.frequency).toBe(42);
    expect(result.weight).toBe(0.85);
    expect(result.sourceRefs).toHaveLength(1);
  });

  it("fails when required fields are missing", () => {
    const invalid = { id: "term-002", name: "Incomplete" };
    const effect = Schema.decodeUnknown(GlossaryTermSchema)(invalid);
    const result = Effect.runSync(Effect.either(effect));
    expect(result._tag).toBe("Left");
  });
});
