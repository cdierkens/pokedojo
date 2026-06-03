import type { GlossaryDoc } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { publishGlossaryTerms } from "../publish.js";

function makeMockQueries(existingDocs: GlossaryDoc[] = []) {
  const upserted: GlossaryDoc[] = [];
  return {
    queries: {
      batchUpsert: (terms: GlossaryDoc[]) => {
        upserted.push(...terms);
        return Effect.succeed(terms.length);
      },
      list: () => Effect.succeed(existingDocs),
    },
    upserted,
  };
}

describe("publishGlossaryTerms", () => {
  it("creates new extracted terms for IDs not in Firestore", async () => {
    const { queries, upserted } = makeMockQueries([]);

    const aggregated = [
      {
        aliases: ["gust"],
        categories: ["mechanic" as const],
        definition: "Forcing switch",
        frequency: 3,
        id: "gusting",
        name: "gusting",
        sourceRefs: [{ contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "youtube" }],
        usageContexts: ["He gusted up"],
      },
    ];

    const count = await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(count).toBe(1);
    expect(upserted).toHaveLength(1);
    expect(upserted[0].confidence).toBe("extracted");
    expect(upserted[0].definition).toBe("Forcing switch");
    expect(upserted[0].frequency).toBe(3);
    expect(upserted[0].id).toBe("gusting");
  });

  it("only updates frequency/sourceRefs for curated terms", async () => {
    const existingCurated: GlossaryDoc = {
      aliases: ["gust", "gusted"],
      categories: ["mechanic"],
      confidence: "curated",
      contentMode: "plain",
      createdAt: "2026-01-01T00:00:00Z",
      definition: "Human-written definition",
      frequency: 10,
      id: "gusting",
      lastRefinedAt: "2026-01-01T00:00:00Z",
      name: "Gusting",
      related: [],
      sourceRefs: [],
      usageContexts: ["existing context"],
      weight: 0.9,
    };

    const { queries, upserted } = makeMockQueries([existingCurated]);

    const aggregated = [
      {
        aliases: ["gust"],
        categories: ["mechanic" as const],
        definition: "LLM definition (should be ignored)",
        frequency: 5,
        id: "gusting",
        name: "gusting",
        sourceRefs: [{ contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "youtube" }],
        usageContexts: ["He gusted"],
      },
    ];

    await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(upserted).toHaveLength(1);
    // Preserves human definition
    expect(upserted[0].definition).toBe("Human-written definition");
    // Updates frequency (additive)
    expect(upserted[0].frequency).toBe(15);
    // Preserves confidence
    expect(upserted[0].confidence).toBe("curated");
    // Appends new source refs
    expect(upserted[0].sourceRefs).toHaveLength(1);
    // Preserves weight
    expect(upserted[0].weight).toBe(0.9);
  });

  it("updates all fields for draft/extracted terms", async () => {
    const existingDraft: GlossaryDoc = {
      aliases: [],
      categories: ["slang"],
      confidence: "extracted",
      contentMode: "plain",
      createdAt: "2026-06-01T00:00:00Z",
      definition: "Short def",
      frequency: 1,
      id: "brick",
      lastRefinedAt: "2026-06-01T00:00:00Z",
      name: "brick",
      related: [],
      sourceRefs: [],
      usageContexts: ["old context"],
      weight: 0,
    };

    const { queries, upserted } = makeMockQueries([existingDraft]);

    const aggregated = [
      {
        aliases: ["bricked", "bricking"],
        categories: ["slang" as const],
        definition: "A much longer and better definition about having a completely dead hand",
        frequency: 4,
        id: "brick",
        name: "brick",
        sourceRefs: [{ contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "reddit" }],
        usageContexts: ["Bricked so hard"],
      },
    ];

    await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(upserted[0].definition).toBe("A much longer and better definition about having a completely dead hand");
    expect(upserted[0].frequency).toBe(5);
    expect(upserted[0].aliases).toContain("bricked");
    expect(upserted[0].aliases).toContain("bricking");
  });

  it("returns 0 for empty input", async () => {
    const { queries } = makeMockQueries([]);
    const count = await Effect.runPromise(publishGlossaryTerms([], queries));
    expect(count).toBe(0);
  });
});
