import { describe, expect, it } from "vitest";

import type { FacetSpec } from "./types.js";

import { facetWords, stripAbsorbedFacets, stripFacetWords } from "./absorbed-words.js";

describe("facetWords", () => {
  it("expands an energy type to its colloquial aliases", () => {
    expect(facetWords("type", "darkness")).toContain("dark");
    expect(facetWords("type", "lightning")).toContain("electric");
  });

  it("expands a category to the words that imply it", () => {
    expect(facetWords("category", "trainer")).toEqual(
      expect.arrayContaining(["trainer", "supporter", "item", "tool", "stadium"]),
    );
  });

  it("has no words for a facet the query never spells out", () => {
    expect(facetWords("hasAbility", "true")).toEqual([]);
  });
});

describe("stripFacetWords", () => {
  it("removes one type claim and leaves the rest of the query", () => {
    expect(stripFacetWords("water pokemon that draw", "type", "water")).toBe("pokemon that draw");
  });

  it("leaves the query alone when the facet is not in it", () => {
    expect(stripFacetWords("pokemon that draw", "type", "water")).toBe("pokemon that draw");
  });

  it("removes only the named category, not a sibling key", () => {
    expect(stripFacetWords("water pokemon that draw", "category", "pokemon")).toBe("water that draw");
  });

  it("removes a numeric bound", () => {
    expect(stripFacetWords("300 HP water pokemon", "hp", "300")).toBe("water pokemon");
  });

  it("collapses the whitespace it leaves behind", () => {
    expect(stripFacetWords("a  water  pokemon", "type", "water")).toBe("a pokemon");
  });
});

describe("stripAbsorbedFacets", () => {
  it("removes every absorbed attribute word", () => {
    const facets: FacetSpec = {
      category: new Set(["pokemon"]),
      functions: new Set([{ function: "draw" }]),
      type: new Set(["water"]),
    };
    expect(stripAbsorbedFacets("water pokemon that draw", facets)).toBe("that draw");
  });

  it("keeps function verbs — they are the ranking signal, not a filter", () => {
    const facets: FacetSpec = { functions: new Set([{ function: "heal" }]) };
    expect(stripAbsorbedFacets("heal a big ex", facets)).toBe("heal a big ex");
  });

  it("keeps words that are not facet values", () => {
    const facets: FacetSpec = { type: new Set(["water"]) };
    expect(stripAbsorbedFacets("water that draws a lot", facets)).toBe("that draws a lot");
  });

  it("is a no-op for an empty spec", () => {
    expect(stripAbsorbedFacets("water pokemon that draw", {})).toBe("water pokemon that draw");
  });

  it("removes a stage word", () => {
    const facets: FacetSpec = { stage: new Set(["stage2"]) };
    expect(stripAbsorbedFacets("stage 2 water pokemon", facets)).toBe("water pokemon");
  });

  it("does not strip a number that is not a facet bound", () => {
    const facets: FacetSpec = { hp: { min: 300 } };
    expect(stripAbsorbedFacets("draw 3 cards with 300 HP", facets)).toBe("draw 3 cards with");
  });
});
