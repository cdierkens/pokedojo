import { Effect } from "effect";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { buildEmbeddingText, EmbeddingCardDocSchema } from "./embedding-text.js";

describe("EmbeddingCardDocSchema", () => {
  it("accepts numeric attack damage as stored in Firestore", async () => {
    const doc = await Effect.runPromise(
      Schema.decodeUnknown(EmbeddingCardDocSchema, { onExcessProperty: "ignore" })({
        abilities: null,
        attacks: [{ damage: 30, effect: "Switch.", name: "Poke" }],
        category: "Pokemon",
        docId: "X-001",
        effect: null,
        name: "Testmon",
        stage: "Basic",
      }),
    );
    expect(doc.attacks?.[0]?.damage).toBe(30);
  });
});

describe("buildEmbeddingText", () => {
  it("joins name, stage/category, effect, abilities and attacks", () => {
    const text = buildEmbeddingText({
      abilities: [{ effect: "Draw a card.", name: "Scan", type: "Ability" }],
      attacks: [{ damage: "30", effect: "Switch.", name: "Poke" }],
      category: "Pokemon",
      docId: "X-001",
      effect: null,
      name: "Testmon",
      stage: "Basic",
    });
    expect(text).toBe("Testmon. Basic Pokemon. Ability Scan: Draw a card. Attack Poke: Switch.");
  });

  it("uses the effect text for trainers", () => {
    const text = buildEmbeddingText({
      abilities: null, attacks: null, category: "Trainer", docId: "X-002", effect: "Search your deck.", name: "Ball", stage: null,
    });
    expect(text).toBe("Ball. Search your deck.");
  });
});
