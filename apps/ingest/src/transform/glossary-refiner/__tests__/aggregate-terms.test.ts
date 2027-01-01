import { describe, expect, it } from "vitest";

import type { GlossaryExtractionOutput } from "../pass-extraction.js";

import { aggregateExtractedTerms } from "../aggregate-terms.js";

describe("aggregateExtractedTerms", () => {
  it("merges duplicate terms across items and sums frequency", () => {
    const outputs: GlossaryExtractionOutput[] = [
      {
        extracted_at: "2026-06-03T00:00:00Z",
        prompt_hash: "abc",
        run_id: "run-1",
        source: "youtube",
        source_item_id: "yt:1",
        terms: [
          { aliases: ["gust"], category: "mechanic", definition: "Forcing switch", term: "gusting", usageContext: "He gusted the bench" },
        ],
      },
      {
        extracted_at: "2026-06-03T00:00:00Z",
        prompt_hash: "abc",
        run_id: "run-1",
        source: "pokebeach",
        source_item_id: "pb:1",
        terms: [
          { aliases: ["gusted"], category: "mechanic", definition: "Forcing bench to active", term: "gusting", usageContext: "Gusting is common" },
          { aliases: [], category: "slang", definition: "Dead hand", term: "brick", usageContext: "Bricked hard" },
        ],
      },
    ];

    const result = aggregateExtractedTerms(outputs);

    expect(result).toHaveLength(2);
    const gusting = result.find((t) => t.id === "gusting");
    expect(gusting).toBeDefined();
    expect(gusting?.frequency).toBe(2);
    expect(gusting?.sourceRefs).toHaveLength(2);
    expect(gusting?.usageContexts).toHaveLength(2);
    expect(gusting?.aliases).toContain("gust");
    expect(gusting?.aliases).toContain("gusted");
  });

  it("normalizes term IDs to kebab-case slugs", () => {
    const outputs: GlossaryExtractionOutput[] = [
      {
        extracted_at: "2026-06-03T00:00:00Z",
        prompt_hash: "abc",
        run_id: "run-1",
        source: "reddit",
        source_item_id: "rd:1",
        terms: [
          { aliases: [], category: "mechanic", definition: "KO between turns", term: "Check-Step KO", usageContext: "Check step KO'd" },
        ],
      },
    ];

    const result = aggregateExtractedTerms(outputs);
    expect(result[0].id).toBe("check-step-ko");
    expect(result[0].name).toBe("Check-Step KO");
  });

  it("removes straight and curly apostrophes from term IDs", () => {
    const outputs: GlossaryExtractionOutput[] = [
      {
        extracted_at: "2026-06-03T00:00:00Z",
        prompt_hash: "abc",
        run_id: "run-1",
        source: "reddit",
        source_item_id: "rd:1",
        terms: [
          { aliases: [], category: "slang", definition: "Retired card verb", term: "Boss’d", usageContext: "got boss’d" },
          { aliases: [], category: "slang", definition: "Retired card verb", term: "Iono'd", usageContext: "got iono'd" },
          { aliases: [], category: "slang", definition: "Stored glossary term", term: "team rocket's mewtwo deck", usageContext: "team rocket's mewtwo deck" },
        ],
      },
    ];

    const result = aggregateExtractedTerms(outputs);
    expect(result.map((term) => term.id)).toEqual(["bossd", "ionod", "team-rockets-mewtwo-deck"]);
  });

  it("uses first definition encountered as the canonical one", () => {
    const outputs: GlossaryExtractionOutput[] = [
      {
        extracted_at: "2026-06-03T00:00:00Z",
        prompt_hash: "abc",
        run_id: "run-1",
        source: "youtube",
        source_item_id: "yt:1",
        terms: [
          { aliases: [], category: "slang", definition: "First definition", term: "donk", usageContext: "ctx1" },
        ],
      },
      {
        extracted_at: "2026-06-03T00:00:00Z",
        prompt_hash: "abc",
        run_id: "run-1",
        source: "reddit",
        source_item_id: "rd:2",
        terms: [
          { aliases: [], category: "slang", definition: "Second definition", term: "donk", usageContext: "ctx2" },
        ],
      },
    ];

    const result = aggregateExtractedTerms(outputs);
    expect(result[0].definition).toBe("First definition");
  });

  it("returns empty array for empty input", () => {
    expect(aggregateExtractedTerms([])).toEqual([]);
  });

  it("deduplicates aliases (case-insensitive)", () => {
    const outputs: GlossaryExtractionOutput[] = [
      {
        extracted_at: "2026-06-03T00:00:00Z",
        prompt_hash: "abc",
        run_id: "run-1",
        source: "youtube",
        source_item_id: "yt:1",
        terms: [
          { aliases: ["Gust", "gusted"], category: "mechanic", definition: "d", term: "gusting", usageContext: "c1" },
        ],
      },
      {
        extracted_at: "2026-06-03T00:00:00Z",
        prompt_hash: "abc",
        run_id: "run-1",
        source: "reddit",
        source_item_id: "rd:1",
        terms: [
          { aliases: ["gust", "GUSTED"], category: "mechanic", definition: "d", term: "gusting", usageContext: "c2" },
        ],
      },
    ];

    const result = aggregateExtractedTerms(outputs);
    const gusting = result.find((t) => t.id === "gusting");
    expect(gusting?.aliases).toHaveLength(2);
    expect(gusting?.aliases).toContain("gust");
    expect(gusting?.aliases).toContain("gusted");
  });
});
