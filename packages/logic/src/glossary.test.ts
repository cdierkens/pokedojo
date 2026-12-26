import { GlossaryConcept } from "@pokedojo/types";
import { describe, expect, it } from "vitest";

import { GlossaryConceptWithFrequency, searchGlossary } from "./glossary";

const mockConcepts: GlossaryConcept[] = [
  {
    aliases: ["Turn Order"],
    category: "Game State",
    definition: "The order of operations.",
    developer_rule: "Rule 1",
    id: "sequencing",
    name: "Sequencing",
    related: [],
  },
  {
    aliases: ["The Map"],
    category: "Strategy",
    definition: "Planning prizes.",
    developer_rule: "Rule 2",
    id: "prize_mapping",
    name: "Prize Mapping",
    related: [],
  },
];

const mockConceptsWithFrequency: GlossaryConceptWithFrequency[] = [
  {
    aliases: ["Turn Order"],
    category: "Game State",
    definition: "The order of operations.",
    developer_rule: "Rule 1",
    frequency: 10,
    id: "sequencing",
    name: "Sequencing",
    related: [],
    weight: 0.8,
  },
  {
    aliases: ["The Map"],
    category: "Strategy",
    definition: "Planning prizes.",
    developer_rule: "Rule 2",
    frequency: 4,
    id: "prize_mapping",
    name: "Prize Mapping",
    related: [],
    weight: 0.13,
  },
  {
    aliases: ["Deck Thinning"],
    category: "Resource Management",
    definition: "Removing unnecessary cards from your deck.",
    developer_rule: "Rule 3",
    frequency: 7,
    id: "thinning",
    name: "Thinning",
    related: [],
    weight: 0.5,
  },
];

const sortConcepts: GlossaryConceptWithFrequency[] = [
  {
    aliases: [],
    category: "Game State",
    definition: "Lower-case name, highest id; default locale sorts it first but base tiebreak puts it second.",
    developer_rule: "Rule 3",
    frequency: 3,
    id: "zzz-lower-id",
    name: "alpha",
    related: [],
    weight: 0.1,
  },
  {
    aliases: [],
    category: "Game State",
    definition: "Last name, middle id; ID-only sorting would put it second.",
    developer_rule: "Rule 2",
    frequency: 2,
    id: "mmm-zeta-id",
    name: "Zeta Term",
    related: [],
    weight: 0.9,
  },
  {
    aliases: [],
    category: "Game State",
    definition: "Upper-case name, lowest id; base tiebreak puts it first.",
    developer_rule: "Rule 1",
    frequency: 1,
    id: "aaa-upper-id",
    name: "Alpha",
    related: [],
    weight: 0.8,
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

  it("should sort alphabetically by name when query is empty", () => {
    const results = searchGlossary(sortConcepts, "");
    expect(results).toHaveLength(3);
    expect(results.map((r) => r.id)).toEqual([
      "aaa-upper-id",
      "zzz-lower-id",
      "mmm-zeta-id",
    ]);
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
