import type { GlossaryDoc } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { publishDefinedTerms, publishGlossaryTerms } from "../publish.js";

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

  it("skips retired glossary ids", async () => {
    const { queries, upserted } = makeMockQueries([]);

    const aggregated = [
      {
        aliases: ["iono"],
        categories: ["slang" as const],
        definition: "Retired card verb",
        frequency: 2,
        id: "ionod",
        name: "Iono'd",
        sourceRefs: [{ contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "reddit" }],
        usageContexts: ["got iono'd"],
      },
    ];

    const count = await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(count).toBe(0);
    expect(upserted).toHaveLength(0);
  });

  it("skips retired term name variants whose slug differs from the retired id", async () => {
    const { queries, upserted } = makeMockQueries([]);

    const aggregated = [
      {
        aliases: ["boss"],
        categories: ["slang" as const],
        definition: "Retired card verb",
        frequency: 2,
        id: "bossed",
        name: "Bossed",
        sourceRefs: [{ contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "reddit" }],
        usageContexts: ["got bossed"],
      },
    ];

    const count = await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(count).toBe(0);
    expect(upserted).toHaveLength(0);
  });

  it("maps terms to curated docs when the name slug differs from the curated id", async () => {
    const existingCurated: GlossaryDoc = {
      aliases: ["cups", "cup", "league cups"],
      categories: ["format"],
      confidence: "curated",
      contentMode: "plain",
      createdAt: "2026-01-01T00:00:00Z",
      definition: "A local Play! Pokemon event.",
      frequency: 3,
      id: "cups",
      lastRefinedAt: "2026-01-01T00:00:00Z",
      name: "League Cup",
      related: [],
      sourceRefs: [],
      usageContexts: [],
      weight: 0.9,
    };
    const { queries, upserted } = makeMockQueries([existingCurated]);

    const aggregated = [
      {
        aliases: ["league cups"],
        categories: ["format" as const],
        definition: "A local event.",
        frequency: 5,
        id: "league-cup",
        name: "League Cup",
        sourceRefs: [{ contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "reddit" }],
        usageContexts: ["played at a league cup"],
      },
    ];

    const count = await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(count).toBe(1);
    expect(upserted).toHaveLength(1);
    expect(upserted[0]).toMatchObject({
      confidence: "curated",
      frequency: 8,
      id: "cups",
      name: "League Cup",
    });
  });
});

describe("publishDefinedTerms", () => {
  it("promotes extracted terms to draft with improved definition", async () => {
    const existing: GlossaryDoc = {
      aliases: ["gust"],
      categories: ["mechanic"],
      confidence: "extracted",
      contentMode: "plain",
      createdAt: "2025-01-01T00:00:00Z",
      definition: "Old short definition",
      frequency: 5,
      id: "gusting",
      lastRefinedAt: "2025-01-01T00:00:00Z",
      name: "gusting",
      related: [],
      sourceRefs: [{ contentType: "extracted", retrievedAt: "2025-01-01T00:00:00Z", source: "youtube" }],
      usageContexts: ["He gusted up"],
      weight: 0,
    };

    const { queries, upserted } = makeMockQueries([existing]);

    const results = [
      {
        definition: "A strategy where a player forces the opponent's benched Pokémon into the active position.",
        promptHash: "abc123",
        relatedTerms: ["boss", "escape-rope"],
        termId: "gusting",
      },
    ];

    const count = await Effect.runPromise(publishDefinedTerms(results, [existing], queries));

    expect(count).toBe(1);
    expect(upserted[0].confidence).toBe("draft");
    expect(upserted[0].definedBy).toBe("llm");
    expect(upserted[0].definition).toContain("forces the opponent");
    expect(upserted[0].related).toContain("boss");
    expect(upserted[0].related).toContain("escape-rope");
  });

  it("skips curated terms", async () => {
    const existing: GlossaryDoc = {
      aliases: [],
      categories: ["mechanic"],
      confidence: "curated",
      contentMode: "plain",
      createdAt: "2025-01-01T00:00:00Z",
      definition: "Human-written definition",
      frequency: 10,
      id: "gusting",
      lastRefinedAt: "2025-01-01T00:00:00Z",
      name: "gusting",
      related: [],
      sourceRefs: [],
      usageContexts: [],
      weight: 0.9,
    };

    const { queries, upserted } = makeMockQueries([existing]);

    const results = [
      {
        definition: "LLM definition (should be ignored)",
        promptHash: "abc123",
        relatedTerms: [],
        termId: "gusting",
      },
    ];

    const count = await Effect.runPromise(publishDefinedTerms(results, [existing], queries));

    expect(count).toBe(0);
    expect(upserted).toHaveLength(0);
  });

  it("skips terms not found in existing list", async () => {
    const { queries, upserted } = makeMockQueries([]);

    const results = [
      {
        definition: "New def",
        promptHash: "abc123",
        relatedTerms: [],
        termId: "nonexistent",
      },
    ];

    const count = await Effect.runPromise(publishDefinedTerms(results, [], queries));

    expect(count).toBe(0);
    expect(upserted).toHaveLength(0);
  });

  it("skips retired terms", async () => {
    const existing: GlossaryDoc = {
      aliases: [],
      categories: ["mechanic"],
      confidence: "draft",
      contentMode: "plain",
      createdAt: "2025-01-01T00:00:00Z",
      definition: "Old def",
      frequency: 3,
      id: "ionod",
      lastRefinedAt: "2025-01-01T00:00:00Z",
      name: "Iono'd",
      related: [],
      sourceRefs: [],
      usageContexts: [],
      weight: 0,
    };

    const { queries, upserted } = makeMockQueries([existing]);

    const results = [
      {
        definition: "Retired definition",
        promptHash: "abc123",
        relatedTerms: [],
        termId: "ionod",
      },
    ];

    const count = await Effect.runPromise(publishDefinedTerms(results, [existing], queries));

    expect(count).toBe(0);
    expect(upserted).toHaveLength(0);
  });

  it("returns 0 for empty results", async () => {
    const { queries } = makeMockQueries([]);
    const count = await Effect.runPromise(publishDefinedTerms([], [], queries));
    expect(count).toBe(0);
  });

  it("merges related terms with existing", async () => {
    const existing: GlossaryDoc = {
      aliases: [],
      categories: ["mechanic"],
      confidence: "extracted",
      contentMode: "plain",
      createdAt: "2025-01-01T00:00:00Z",
      definition: "Old def",
      frequency: 3,
      id: "gusting",
      lastRefinedAt: "2025-01-01T00:00:00Z",
      name: "gusting",
      related: ["boss"],
      sourceRefs: [{ contentType: "extracted", retrievedAt: "2025-01-01T00:00:00Z", source: "youtube" }],
      usageContexts: ["example"],
      weight: 0,
    };

    const { queries, upserted } = makeMockQueries([existing]);

    const results = [
      {
        definition: "Better def",
        promptHash: "abc123",
        relatedTerms: ["boss", "escape-rope"],
        termId: "gusting",
      },
    ];

    await Effect.runPromise(publishDefinedTerms(results, [existing], queries));

    expect(upserted[0].related).toContain("boss");
    expect(upserted[0].related).toContain("escape-rope");
    // No duplicates
    expect(upserted[0].related.filter((r) => r === "boss")).toHaveLength(1);
  });
});
