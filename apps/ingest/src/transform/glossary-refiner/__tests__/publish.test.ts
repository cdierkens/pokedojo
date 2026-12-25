import type { GlossaryDoc } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { publishDefinedTerms, publishGlossaryTerms } from "../publish.js";

function makeCuratedDoc(
  overrides: Partial<GlossaryDoc> & Pick<GlossaryDoc, "aliases" | "id" | "name">,
): GlossaryDoc {
  return {
    categories: ["mechanic"],
    confidence: "curated",
    contentMode: "plain",
    createdAt: "2026-01-01T00:00:00Z",
    definition: "Curated definition.",
    frequency: 0,
    lastRefinedAt: "2026-01-01T00:00:00Z",
    related: [],
    sourceRefs: [],
    usageContexts: [],
    weight: 0.9,
    ...overrides,
  };
}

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
    // Appends new usage contexts
    expect(upserted[0].usageContexts).toEqual(["existing context", "He gusted"]);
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
    expect(upserted[0].sourceRefs).toHaveLength(1);
    expect(upserted[0].usageContexts).toEqual(["old context", "Bricked so hard"]);
  });

  it("keeps an existing longer definition on draft/extracted updates", async () => {
    const existingDraft: GlossaryDoc = {
      aliases: [],
      categories: ["mechanic"],
      confidence: "extracted",
      contentMode: "plain",
      createdAt: "2026-06-01T00:00:00Z",
      definition: "A longer existing definition that should be retained",
      frequency: 2,
      id: "brick",
      lastRefinedAt: "2026-06-01T00:00:00Z",
      name: "brick",
      related: [],
      sourceRefs: [{ contentType: "extracted", retrievedAt: "2026-06-01T00:00:00Z", source: "youtube" }],
      usageContexts: ["old context"],
      weight: 0,
    };
    const { queries, upserted } = makeMockQueries([existingDraft]);

    const aggregated = [
      {
        aliases: [],
        categories: ["mechanic" as const],
        definition: "Short def",
        frequency: 1,
        id: "brick",
        name: "brick",
        sourceRefs: [{ contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "reddit" }],
        usageContexts: ["new context"],
      },
    ];

    await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(upserted[0].definition).toBe("A longer existing definition that should be retained");
    expect(upserted[0].frequency).toBe(3);
    expect(upserted[0].sourceRefs).toHaveLength(2);
    expect(upserted[0].usageContexts).toEqual(["old context", "new context"]);
  });

  it("replaces categories on draft/extracted updates when incoming categories are nonempty", async () => {
    const existingDraft: GlossaryDoc = {
      aliases: [],
      categories: ["mechanic", "slang"],
      confidence: "draft",
      contentMode: "plain",
      createdAt: "2026-06-01T00:00:00Z",
      definition: "Short def",
      frequency: 1,
      id: "brick",
      lastRefinedAt: "2026-06-01T00:00:00Z",
      name: "brick",
      related: [],
      sourceRefs: [],
      usageContexts: [],
      weight: 0,
    };
    const { queries, upserted } = makeMockQueries([existingDraft]);

    const aggregated = [
      {
        aliases: [],
        categories: ["mechanic" as const],
        definition: "Better definition",
        frequency: 1,
        id: "brick",
        name: "brick",
        sourceRefs: [],
        usageContexts: ["context"],
      },
    ];

    await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(upserted[0].categories).toEqual(["mechanic"]);
  });

  it("returns 0 for empty input", async () => {
    const { queries } = makeMockQueries([]);
    const count = await Effect.runPromise(publishGlossaryTerms([], queries));
    expect(count).toBe(0);
  });

  it("skips retired glossary ids even when name and aliases are not retired", async () => {
    const { queries, upserted } = makeMockQueries([]);

    const aggregated = [
      {
        aliases: ["turbo card"],
        categories: ["slang" as const],
        definition: "Retired card verb",
        frequency: 2,
        id: "ionod",
        name: "Turbo Card",
        sourceRefs: [{ contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "reddit" }],
        usageContexts: ["got turbo"],
      },
    ];

    const count = await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(count).toBe(0);
    expect(upserted).toHaveLength(0);
  });

  it("skips retired term name variants whose id and aliases are not retired", async () => {
    const { queries, upserted } = makeMockQueries([]);

    const aggregated = [
      {
        aliases: ["instant boss"],
        categories: ["slang" as const],
        definition: "Retired card verb",
        frequency: 2,
        id: "boss-d",
        name: "Boss’d",
        sourceRefs: [{ contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "reddit" }],
        usageContexts: ["got boss’d"],
      },
    ];

    const count = await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(count).toBe(0);
    expect(upserted).toHaveLength(0);
  });

  it("skips terms whose only retired match is an alias", async () => {
    const { queries, upserted } = makeMockQueries([]);

    const aggregated = [
      {
        aliases: ["checkmate"],
        categories: ["slang" as const],
        definition: "Alias collision with retired term",
        frequency: 1,
        id: "fresh-term",
        name: "Fresh Term",
        sourceRefs: [],
        usageContexts: ["fresh term"],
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

  it("updates protected curated docs when retired keys collide with their names or aliases", async () => {
    const existing = [
      makeCuratedDoc({ aliases: ["check step"], frequency: 1, id: "check-step-ko", name: "Check-Step KO" }),
      makeCuratedDoc({ aliases: ["mirror", "mirrors"], frequency: 1, id: "mirrors", name: "Mirror Match" }),
      makeCuratedDoc({ aliases: ["lethal", "game", "checkmate"], id: "lethal", name: "Lethal" }),
      makeCuratedDoc({ aliases: ["regional", "regionals"], frequency: 2, id: "regional", name: "Regional Championship" }),
      makeCuratedDoc({ aliases: ["ptcgl", "tcg live"], id: "ptcgl", name: "PTCGL" }),
    ];
    const { queries, upserted } = makeMockQueries(existing);
    const sourceRef = { contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "reddit" };

    const aggregated = [
      { aliases: [], categories: ["mechanic" as const], definition: "d", frequency: 1, id: "check-step-ko", name: "Check-Step KO", sourceRefs: [sourceRef], usageContexts: ["ctx1"] },
      { aliases: ["mirror"], categories: ["slang" as const], definition: "d", frequency: 2, id: "mirror-match", name: "Mirror Match", sourceRefs: [sourceRef], usageContexts: ["ctx2"] },
      { aliases: ["checkmate"], categories: ["slang" as const], definition: "d", frequency: 1, id: "lethal", name: "Lethal", sourceRefs: [sourceRef], usageContexts: ["ctx3"] },
      { aliases: ["regionals"], categories: ["format" as const], definition: "d", frequency: 1, id: "regional-championship", name: "Regional Championship", sourceRefs: [sourceRef], usageContexts: ["ctx4"] },
      { aliases: ["tcg live"], categories: ["format" as const], definition: "d", frequency: 1, id: "ptcgl", name: "PTCGL", sourceRefs: [sourceRef], usageContexts: ["ctx5"] },
    ];

    const count = await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(count).toBe(5);
    expect(upserted).toHaveLength(5);
    expect(upserted.map((doc) => doc.id).sort()).toEqual([
      "check-step-ko",
      "lethal",
      "mirrors",
      "ptcgl",
      "regional",
    ]);
    expect(upserted.find((doc) => doc.id === "mirrors")?.frequency).toBe(3);
    expect(upserted.find((doc) => doc.id === "regional")?.frequency).toBe(3);
    expect(upserted.every((doc) => doc.confidence === "curated")).toBe(true);
  });

  it("merges multiple aggregated terms that resolve to the same curated doc", async () => {
    const existingCurated = makeCuratedDoc({
      aliases: ["cups", "cup", "league cups"],
      categories: ["format"],
      frequency: 3,
      id: "cups",
      name: "League Cup",
    });
    const { queries, upserted } = makeMockQueries([existingCurated]);
    const sourceRef = { contentType: "extracted", retrievedAt: "2026-06-03T00:00:00Z", source: "reddit" };

    const aggregated = [
      { aliases: ["league cups"], categories: ["format" as const], definition: "d", frequency: 5, id: "league-cup", name: "League Cup", sourceRefs: [sourceRef], usageContexts: ["ctx1"] },
      { aliases: [], categories: ["format" as const], definition: "d", frequency: 2, id: "league-cups", name: "League Cups", sourceRefs: [sourceRef], usageContexts: ["ctx2"] },
    ];

    const count = await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(count).toBe(1);
    expect(upserted).toHaveLength(1);
    expect(upserted[0]).toMatchObject({
      frequency: 10,
      id: "cups",
    });
    expect(upserted[0].sourceRefs).toHaveLength(2);
    expect(upserted[0].usageContexts).toEqual(["ctx1", "ctx2"]);
  });

  it("skips the bare retired card name N", async () => {
    const { queries, upserted } = makeMockQueries([]);

    const aggregated = [
      { aliases: [], categories: ["slang" as const], definition: "Retired card name", frequency: 1, id: "n", name: "N", sourceRefs: [], usageContexts: ["N to 1"] },
    ];

    const count = await Effect.runPromise(publishGlossaryTerms(aggregated, queries));

    expect(count).toBe(0);
    expect(upserted).toHaveLength(0);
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
