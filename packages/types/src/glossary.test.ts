import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { GlossaryTermSchema } from "./glossary.js";

const validTerm = {
  aliases: ["Redraw", "Starting Over"],
  category: "Game Rules",
  definition: "When a player has no Basic Pokémon in their opening hand, they reveal their hand, shuffle it back into their deck, and draw a new hand.",
  examples: ["Player drew 7 cards and had no Basics, so they mulliganed."],
  frequency: 42,
  id: "term-001",
  name: "Mulligan",
  related: ["starting-hand", "setup"],
  sourceRefs: [{ retrievedAt: "2025-01-01T00:00:00Z", source: "TCGdex", url: "https://example.com" }],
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
