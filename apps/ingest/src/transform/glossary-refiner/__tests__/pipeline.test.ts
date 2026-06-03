import { describe, expect, it } from "vitest";

import { glossaryRefinerPipeline } from "../pipeline.js";

describe("glossaryRefinerPipeline", () => {
  it("has correct pipeline config", () => {
    expect(glossaryRefinerPipeline.name).toBe("glossary-refiner");
    expect(glossaryRefinerPipeline.passes).toHaveLength(1);
    expect(glossaryRefinerPipeline.passes[0].name).toBe("glossary-extraction");
  });

  it("input query excludes non-prose content types", () => {
    const query = glossaryRefinerPipeline.inputQuery({});
    expect(query.excludeContentTypes).toContain("deck_list");
    expect(query.excludeContentTypes).toContain("card");
    expect(query.excludeContentTypes).toContain("tournament_result");
  });

  it("respects since param for watermark", () => {
    const query = glossaryRefinerPipeline.inputQuery({ since: "2026-06-01T00:00:00Z" });
    expect(query.since).toBe("2026-06-01T00:00:00Z");
  });

  it("defaults batch limit to 50", () => {
    const query = glossaryRefinerPipeline.inputQuery({});
    expect(query.limit).toBe(50);
  });

  it("allows overriding limit", () => {
    const query = glossaryRefinerPipeline.inputQuery({ limit: 10 });
    expect(query.limit).toBe(10);
  });

  it("is manual-only (no schedule)", () => {
    expect(glossaryRefinerPipeline.schedule).toBeNull();
  });
});
