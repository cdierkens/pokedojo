import { describe, it, expect } from "vitest";
import { searchGlossary } from "./glossary";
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
});
