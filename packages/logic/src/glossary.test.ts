import { describe, it, expect } from "vitest";
import { searchGlossary, GlossaryConceptWithFrequency } from "./glossary";
import { GlossaryConcept } from "@pokedojo/types";

const mockConcepts: GlossaryConcept[] = [
  {
    id: "sequencing",
    name: "Sequencing",
    category: "Game State",
    aliases: ["Turn Order"],
    related: [],
    definition: "The order of operations.",
    developer_rule: "Rule 1",
  },
  {
    id: "prize_mapping",
    name: "Prize Mapping",
    category: "Strategy",
    aliases: ["The Map"],
    related: [],
    definition: "Planning prizes.",
    developer_rule: "Rule 2",
  },
];

const mockConceptsWithFrequency: GlossaryConceptWithFrequency[] = [
  {
    id: "sequencing",
    name: "Sequencing",
    category: "Game State",
    aliases: ["Turn Order"],
    related: [],
    definition: "The order of operations.",
    developer_rule: "Rule 1",
    frequency: 10,
    weight: 0.8,
  },
  {
    id: "prize_mapping",
    name: "Prize Mapping",
    category: "Strategy",
    aliases: ["The Map"],
    related: [],
    definition: "Planning prizes.",
    developer_rule: "Rule 2",
    frequency: 4,
    weight: 0.13,
  },
  {
    id: "thinning",
    name: "Thinning",
    category: "Resource Management",
    aliases: ["Deck Thinning"],
    related: [],
    definition: "Removing unnecessary cards from your deck.",
    developer_rule: "Rule 3",
    frequency: 7,
    weight: 0.5,
  },
];

describe("searchGlossary", () => {
  it("should return all concepts when query is empty", () => {
    expect(searchGlossary(mockConcepts, "")).toHaveLength(2);
  });

  it("should find by name", () => {
    const results = searchGlossary(mockConcepts, "sequencing");
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("sequencing");
  });

  it("should find by alias", () => {
    const results = searchGlossary(mockConcepts, "The Map");
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("prize_mapping");
  });

  it("should find by category", () => {
    const results = searchGlossary(mockConcepts, "Strategy");
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("prize_mapping");
  });

  it("should be case-insensitive", () => {
    const results = searchGlossary(mockConcepts, "SEQUENCING");
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("sequencing");
  });

  it("should sort by weight when query is empty", () => {
    const results = searchGlossary(mockConceptsWithFrequency, "");
    expect(results).toHaveLength(3);
    expect(results[0].id).toBe("sequencing");
    expect(results[1].id).toBe("thinning");
    expect(results[2].id).toBe("prize_mapping");
  });

  it("should rank exact match highest", () => {
    const results = searchGlossary(mockConceptsWithFrequency, "Sequencing");
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("sequencing");
  });

  it("should apply weight boost for partial matches", () => {
    const results = searchGlossary(mockConceptsWithFrequency, "ing");
    expect(results.length).toBeGreaterThanOrEqual(2);
    const thinningIdx = results.findIndex((c) => c.id === "thinning");
    const prizeMappingIdx = results.findIndex((c) => c.id === "prize_mapping");
    expect(thinningIdx).toBeLessThan(prizeMappingIdx);
  });
});
