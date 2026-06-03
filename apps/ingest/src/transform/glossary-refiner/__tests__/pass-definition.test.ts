import type { GlossaryDoc } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { GeminiApiError } from "../../../summarize/gemini.js";
import { geminiCacheStubs } from "../../../test-helpers/gemini-stubs.js";
import { type DefinitionPassContext, executeDefinitionPass, filterEligibleTerms } from "../pass-definition.js";

const MOCK_DEFINITION_RESPONSE = {
  definition: "A strategy where a player forces the opponent's benched Pokémon into the active position using cards like Boss's Orders or Escape Rope, often to target a vulnerable setup Pokémon for a knockout.",
  relatedTerms: ["boss", "escape-rope", "bench"],
};

function makeCtx(response: unknown = MOCK_DEFINITION_RESPONSE): DefinitionPassContext {
  return {
    llm: {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(JSON.stringify(response)),
      generateJson: () => Effect.succeed(response),
    },
    runId: "test-run-define",
  };
}

function makeTerm(overrides: Partial<GlossaryDoc> = {}): GlossaryDoc {
  return {
    aliases: ["gust", "gusted"],
    categories: ["mechanic"],
    confidence: "extracted",
    contentMode: "plain",
    createdAt: "2025-01-01T00:00:00Z",
    definition: "Forcing opponent's benched Pokémon into active",
    frequency: 5,
    id: "gusting",
    lastRefinedAt: "2025-01-01T00:00:00Z",
    name: "gusting",
    related: [],
    sourceRefs: [
      { contentType: "extracted", retrievedAt: "2025-01-01T00:00:00Z", source: "youtube" },
      { contentType: "extracted", retrievedAt: "2025-01-02T00:00:00Z", source: "pokebeach" },
    ],
    usageContexts: [
      "He gusted up the Pidgeot for game",
      "I needed a gust effect to close it out",
      "Boss's Orders is the best gusting card in format",
    ],
    weight: 0,
    ...overrides,
  };
}

describe("executeDefinitionPass", () => {
  it("generates improved definitions for eligible terms", async () => {
    const terms = [makeTerm()];
    const results = await Effect.runPromise(executeDefinitionPass(terms, makeCtx()));

    expect(results).toHaveLength(1);
    expect(results[0].termId).toBe("gusting");
    expect(results[0].definition).toContain("strategy");
    expect(results[0].relatedTerms).toContain("boss");
  });

  it("skips terms with no usage contexts", async () => {
    const terms = [makeTerm({ usageContexts: [] })];
    const results = await Effect.runPromise(executeDefinitionPass(terms, makeCtx()));
    expect(results).toHaveLength(0);
  });

  it("processes multiple terms in sequence", async () => {
    const terms = [
      makeTerm({ id: "gusting", name: "gusting" }),
      makeTerm({ id: "brick", name: "brick", usageContexts: ["I bricked so hard"] }),
    ];

    const results = await Effect.runPromise(executeDefinitionPass(terms, makeCtx()));
    expect(results).toHaveLength(2);
    expect(results[0].termId).toBe("gusting");
    expect(results[1].termId).toBe("brick");
  });

  it("includes prompt hash in results", async () => {
    const terms = [makeTerm()];
    const results = await Effect.runPromise(executeDefinitionPass(terms, makeCtx()));

    expect(results[0].promptHash).toBeDefined();
    expect(results[0].promptHash.length).toBeGreaterThan(0);
  });

  it("handles LLM errors gracefully", async () => {
    const terms = [makeTerm()];
    const ctx: DefinitionPassContext = {
      llm: {
        ...geminiCacheStubs,
        generateContent: () => Effect.fail(new GeminiApiError({ message: "rate limited" })),
        generateJson: () => Effect.fail(new GeminiApiError({ message: "rate limited" })),
      },
      runId: "test-run-error",
    };

    const result = await Effect.runPromise(
      executeDefinitionPass(terms, ctx).pipe(Effect.either),
    );
    expect(result._tag).toBe("Left");
  });
});

describe("filterEligibleTerms", () => {
  it("includes terms meeting frequency and source thresholds", () => {
    const terms = [makeTerm({ frequency: 3 })];
    const eligible = filterEligibleTerms(terms, { minFrequency: 2, minSources: 1 });
    expect(eligible).toHaveLength(1);
  });

  it("excludes terms below frequency threshold", () => {
    const terms = [makeTerm({ frequency: 1 })];
    const eligible = filterEligibleTerms(terms, { minFrequency: 2, minSources: 1 });
    expect(eligible).toHaveLength(0);
  });

  it("excludes terms below source threshold", () => {
    const terms = [makeTerm({
      sourceRefs: [{ contentType: "extracted", retrievedAt: "2025-01-01T00:00:00Z", source: "youtube" }],
    })];
    const eligible = filterEligibleTerms(terms, { minFrequency: 2, minSources: 2 });
    expect(eligible).toHaveLength(0);
  });

  it("excludes curated terms", () => {
    const terms = [makeTerm({ confidence: "curated" })];
    const eligible = filterEligibleTerms(terms, { minFrequency: 2, minSources: 1 });
    expect(eligible).toHaveLength(0);
  });

  it("excludes verified terms", () => {
    const terms = [makeTerm({ confidence: "verified" })];
    const eligible = filterEligibleTerms(terms, { minFrequency: 2, minSources: 1 });
    expect(eligible).toHaveLength(0);
  });

  it("excludes draft terms (already defined)", () => {
    const terms = [makeTerm({ confidence: "draft" })];
    const eligible = filterEligibleTerms(terms, { minFrequency: 2, minSources: 1 });
    expect(eligible).toHaveLength(0);
  });
});
