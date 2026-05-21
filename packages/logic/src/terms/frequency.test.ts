import type { GlossaryTerm } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { calculateWeights, mergeTermEntries } from "./frequency";

describe("calculateWeights", () => {
  it("should normalize frequencies to 0-1 weight range", () => {
    const terms: GlossaryTerm[] = [
      { aliases: [], category: "Strategy", definition: "", examples: [], frequency: 10, id: "1", name: "Sequencing", related: [], sourceRefs: [], weight: 0 },
      { aliases: [], category: "Strategy", definition: "", examples: [], frequency: 5, id: "2", name: "Prize Mapping", related: [], sourceRefs: [], weight: 0 },
      { aliases: [], category: "Strategy", definition: "", examples: [], frequency: 0, id: "3", name: "Uptrading", related: [], sourceRefs: [], weight: 0 },
    ];
    const result = calculateWeights(terms);
    expect(result[0].weight).toBe(1);
    expect(result[1].weight).toBeCloseTo(0.5, 2);
    expect(result[2].weight).toBe(0);
  });

  it("should return empty array for empty input", () => {
    const result = calculateWeights([]);
    expect(result).toEqual([]);
  });
});

describe("mergeTermEntries", () => {
  it("should add new terms that don't exist in existing array", () => {
    const existing: GlossaryTerm[] = [
      {
        aliases: [], category: "Game State", definition: "Order of operations", examples: [],
        frequency: 5, id: "1", name: "Sequencing",
        related: [], sourceRefs: [], weight: 0.5,
      },
    ];
    const newEntries: GlossaryTerm[] = [
      {
        aliases: [], category: "Strategy", definition: "Planning prizes", examples: [],
        frequency: 3, id: "2", name: "Prize Mapping",
        related: [],
        sourceRefs: [{ retrievedAt: "2026-01-01", source: "test", url: "https://test.com" }], weight: 0,
      },
    ];
    const result = mergeTermEntries(existing, newEntries);
    expect(result).toHaveLength(2);
    expect(result.find((t) => t.name === "Prize Mapping")).toBeDefined();
  });

  it("should merge existing terms by summing frequencies and deduping sourceRefs", () => {
    const existing: GlossaryTerm[] = [
      {
        aliases: [], category: "Game State", definition: "Order of operations", examples: [],
        frequency: 5, id: "1", name: "Sequencing",
        related: [],
        sourceRefs: [{ retrievedAt: "2026-01-01", source: "source1", url: "https://source1.com" }], weight: 0.5,
      },
    ];
    const newEntries: GlossaryTerm[] = [
      {
        aliases: [], category: "Game State", definition: "Order of operations", examples: [],
        frequency: 3, id: "1", name: "Sequencing",
        related: [],
        sourceRefs: [
          { retrievedAt: "2026-01-01", source: "source1", url: "https://source1.com" },
          { retrievedAt: "2026-01-02", source: "source2", url: "https://source2.com" },
        ], weight: 0,
      },
    ];
    const result = mergeTermEntries(existing, newEntries);
    expect(result).toHaveLength(1);
    expect(result[0].frequency).toBe(8);
    expect(result[0].sourceRefs).toHaveLength(2);
  });

  it("should recalculate weights after merging", () => {
    const existing: GlossaryTerm[] = [
      {
        aliases: [], category: "Game State", definition: "Order of operations", examples: [],
        frequency: 10, id: "1", name: "Sequencing",
        related: [], sourceRefs: [], weight: 1,
      },
      {
        aliases: [], category: "Strategy", definition: "Planning prizes", examples: [],
        frequency: 5, id: "2", name: "Prize Mapping",
        related: [], sourceRefs: [], weight: 0.5,
      },
    ];
    const newEntries: GlossaryTerm[] = [
      {
        aliases: [], category: "Strategy", definition: "Planning prizes", examples: [],
        frequency: 10, id: "2", name: "Prize Mapping",
        related: [], sourceRefs: [], weight: 0,
      },
    ];
    const result = mergeTermEntries(existing, newEntries);
    const prizeMapping = result.find((t) => t.name === "Prize Mapping");
    const sequencing = result.find((t) => t.name === "Sequencing");
    expect(prizeMapping?.frequency).toBe(15);
    expect(sequencing?.frequency).toBe(10);
    expect(prizeMapping?.weight).toBe(1);
    expect(sequencing?.weight).toBeCloseTo(0.67, 2);
  });
});
