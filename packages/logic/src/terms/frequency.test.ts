import { describe, it, expect } from "vitest";
import { calculateWeights, mergeTermEntries } from "./frequency";
import type { GlossaryTerm } from "@pokedojo/types";

describe("calculateWeights", () => {
  it("should normalize frequencies to 0-1 weight range", () => {
    const terms: Partial<GlossaryTerm>[] = [
      { id: "1", name: "Sequencing", frequency: 10, weight: 0 },
      { id: "2", name: "Prize Mapping", frequency: 5, weight: 0 },
      { id: "3", name: "Uptrading", frequency: 0, weight: 0 },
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
        id: "1", name: "Sequencing", category: "Game State", aliases: [],
        related: [], definition: "Order of operations", frequency: 5,
        sourceRefs: [], examples: [], weight: 0.5,
      },
    ];
    const newEntries: GlossaryTerm[] = [
      {
        id: "2", name: "Prize Mapping", category: "Strategy", aliases: [],
        related: [], definition: "Planning prizes", frequency: 3,
        sourceRefs: [{ source: "test", url: "https://test.com", retrievedAt: "2026-01-01" }],
        examples: [], weight: 0,
      },
    ];
    const result = mergeTermEntries(existing, newEntries);
    expect(result).toHaveLength(2);
    expect(result.find((t) => t.name === "Prize Mapping")).toBeDefined();
  });

  it("should merge existing terms by summing frequencies and deduping sourceRefs", () => {
    const existing: GlossaryTerm[] = [
      {
        id: "1", name: "Sequencing", category: "Game State", aliases: [],
        related: [], definition: "Order of operations", frequency: 5,
        sourceRefs: [{ source: "source1", url: "https://source1.com", retrievedAt: "2026-01-01" }],
        examples: [], weight: 0.5,
      },
    ];
    const newEntries: GlossaryTerm[] = [
      {
        id: "1", name: "Sequencing", category: "Game State", aliases: [],
        related: [], definition: "Order of operations", frequency: 3,
        sourceRefs: [
          { source: "source1", url: "https://source1.com", retrievedAt: "2026-01-01" },
          { source: "source2", url: "https://source2.com", retrievedAt: "2026-01-02" },
        ],
        examples: [], weight: 0,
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
        id: "1", name: "Sequencing", category: "Game State", aliases: [],
        related: [], definition: "Order of operations", frequency: 10,
        sourceRefs: [], examples: [], weight: 1,
      },
      {
        id: "2", name: "Prize Mapping", category: "Strategy", aliases: [],
        related: [], definition: "Planning prizes", frequency: 5,
        sourceRefs: [], examples: [], weight: 0.5,
      },
    ];
    const newEntries: GlossaryTerm[] = [
      {
        id: "2", name: "Prize Mapping", category: "Strategy", aliases: [],
        related: [], definition: "Planning prizes", frequency: 10,
        sourceRefs: [], examples: [], weight: 0,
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
