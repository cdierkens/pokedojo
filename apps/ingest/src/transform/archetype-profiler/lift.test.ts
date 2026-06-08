import { describe, expect, it } from "vitest";

import type { WeightedDecklistItem } from "./types.js";

import { formClusters } from "./cluster.js";
import { computeLiftPairs, identifyCoreCards, identifyVariableCards } from "./lift.js";

// ---------------------------------------------------------------------------
// Test data: Simulated archetype with known clusters
// ---------------------------------------------------------------------------

function makeWeightedItem(cards: { category: "energy" | "pokemon" | "trainer"; count: number; name: string }[], weight = 1.0): WeightedDecklistItem {
  return {
    archetype: "Test Archetype",
    cards: cards.map((c) => ({ ...c, number: "001", set: "TEST" })),
    placement: 1,
    player: "Player",
    sourceItemId: `item-${Math.random()}`,
    tournamentDate: "2026-06-01",
    tournamentName: "Test",
    weight,
  };
}

// Cluster A: Cards that always appear together (disruption package)
const clusterACards = [
  { category: "trainer" as const, count: 2, name: "Unfair Stamp" },
  { category: "trainer" as const, count: 2, name: "Rosa's" },
  { category: "pokemon" as const, count: 1, name: "Meowth ex" },
];

// Cluster B: Cards that always appear together (energy acceleration)
const clusterBCards = [
  { category: "trainer" as const, count: 4, name: "Rare Candy" },
  { category: "pokemon" as const, count: 3, name: "Dusknoir" },
];

// Core cards: always present
const coreCards = [
  { category: "pokemon" as const, count: 4, name: "Dragapult ex" },
  { category: "pokemon" as const, count: 3, name: "Dreepy" },
  { category: "trainer" as const, count: 4, name: "Irida" },
];

// Items with cluster A present
const itemsWithA: WeightedDecklistItem[] = Array.from({ length: 8 }, () =>
  makeWeightedItem([...coreCards, ...clusterACards]),
);

// Items with cluster B present
const itemsWithB: WeightedDecklistItem[] = Array.from({ length: 6 }, () =>
  makeWeightedItem([...coreCards, ...clusterBCards]),
);

// Items with both clusters
const itemsWithBoth: WeightedDecklistItem[] = Array.from({ length: 3 }, () =>
  makeWeightedItem([...coreCards, ...clusterACards, ...clusterBCards]),
);

const allItems = [...itemsWithA, ...itemsWithB, ...itemsWithBoth];

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("identifyCoreCards", () => {
  it("finds cards above core threshold", () => {
    const core = identifyCoreCards(allItems, 0.9);
    const names = core.map((c) => c.name);

    expect(names).toContain("Dragapult ex");
    expect(names).toContain("Dreepy");
    expect(names).toContain("Irida");
    // Cluster cards are NOT core (they appear in subsets)
    expect(names).not.toContain("Unfair Stamp");
    expect(names).not.toContain("Rare Candy");
  });

  it("includes weighted avg copies", () => {
    const core = identifyCoreCards(allItems, 0.9);
    const dragapult = core.find((c) => c.name === "Dragapult ex");
    expect(dragapult?.avgCopies).toBeCloseTo(4.0);
  });
});

describe("identifyVariableCards", () => {
  it("identifies cards in 15-85% inclusion range", () => {
    const variable = identifyVariableCards(allItems, 0.9);

    // Cluster A cards: present in 11/17 = 64.7%
    expect(variable).toContain("Unfair Stamp");
    expect(variable).toContain("Rosa's");
    expect(variable).toContain("Meowth ex");

    // Cluster B cards: present in 9/17 = 52.9%
    expect(variable).toContain("Rare Candy");
    expect(variable).toContain("Dusknoir");

    // Core cards should NOT be variable
    expect(variable).not.toContain("Dragapult ex");
  });
});

describe("computeLiftPairs", () => {
  it("finds high-lift pairs for co-occurring cards", () => {
    const variable = identifyVariableCards(allItems, 0.9);
    const pairs = computeLiftPairs(allItems, variable, 1.5);

    // Cards within cluster A should have high lift with each other
    const stampRosa = pairs.find(
      (p) => (p.cardA === "Unfair Stamp" && p.cardB === "Rosa's") ||
             (p.cardA === "Rosa's" && p.cardB === "Unfair Stamp"),
    );
    expect(stampRosa).toBeDefined();
    expect(stampRosa!.lift).toBeGreaterThan(1.5);
  });

  it("returns empty for empty input", () => {
    expect(computeLiftPairs([], ["A", "B"], 2.0)).toEqual([]);
  });
});

describe("formClusters", () => {
  it("groups co-occurring cards into clusters", () => {
    const variable = identifyVariableCards(allItems, 0.9);
    const pairs = computeLiftPairs(allItems, variable, 1.5);
    const clusters = formClusters(pairs, allItems, "Test Archetype");

    expect(clusters.length).toBeGreaterThanOrEqual(2);

    // Find the cluster containing Unfair Stamp
    const disruptionCluster = clusters.find((c) =>
      c.cards.some((card) => card.name === "Unfair Stamp"),
    );
    expect(disruptionCluster).toBeDefined();
    expect(disruptionCluster!.cards.some((c) => c.name === "Rosa's")).toBe(true);
    expect(disruptionCluster!.cards.some((c) => c.name === "Meowth ex")).toBe(true);
  });

  it("generates deterministic cluster IDs", () => {
    const variable = identifyVariableCards(allItems, 0.9);
    const pairs = computeLiftPairs(allItems, variable, 1.5);
    const clusters1 = formClusters(pairs, allItems, "Test Archetype");
    const clusters2 = formClusters(pairs, allItems, "Test Archetype");

    expect(clusters1.map((c) => c.id)).toEqual(clusters2.map((c) => c.id));
  });

  it("returns empty for no lift pairs", () => {
    expect(formClusters([], allItems, "Test")).toEqual([]);
  });
});
