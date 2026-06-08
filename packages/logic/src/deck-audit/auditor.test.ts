import { describe, expect, it } from "vitest";

import type { ParsedDecklist } from "../decklist/types.js";
import type { ArchetypeProfile } from "./types.js";

import { auditDeck } from "./auditor.js";

const testProfile: ArchetypeProfile = {
  archetype: "Dragapult ex",
  clusters: [
    {
      avgInclusion: 0.65,
      cards: [
        { avgCopies: 3, category: "pokemon", name: "Dusknoir", weightedInclusion: 0.65 },
        { avgCopies: 4, category: "trainer", name: "Rare Candy", weightedInclusion: 0.65 },
      ],
      id: "cluster-1",
      role: "Evolution accelerator package",
    },
  ],
  coreCards: [
    { avgCopies: 4, category: "pokemon", name: "Dragapult ex", weightedInclusion: 0.95 },
    { avgCopies: 4, category: "pokemon", name: "Drakloak", weightedInclusion: 0.92 },
  ],
  formatWindow: "2025-04-01/2026-06-01",
  lastUpdated: "2026-06-10",
  signatureCards: ["Dragapult ex"],
  totalWeightedLists: 100,
  variableCards: [
    { avgCopies: 2, inclusion: 0.73, name: "Rare Candy" },
    { avgCopies: 3, inclusion: 0.65, name: "Dusknoir" },
  ],
};

const makeDecklist = (cards: { count: number; name: string }[]): ParsedDecklist => ({
  computedTotal: cards.reduce((sum, c) => sum + c.count, 0),
  sections: [
    {
      declaredCount: cards.reduce((sum, c) => sum + c.count, 0),
      entries: cards.map((c) => ({
        count: c.count,
        name: c.name,
        ref: { collectorNumber: 1, setCode: "SVI" },
      })),
      type: "Pokémon",
    },
  ],
});

describe("auditDeck", () => {
  it("reports missing core cards", () => {
    const deck = makeDecklist([
      { count: 4, name: "Dragapult ex" },
      // Drakloak missing!
    ]);
    const result = auditDeck(deck, testProfile);
    expect(result.coreMissing).toHaveLength(1);
    expect(result.coreMissing[0].name).toBe("Drakloak");
  });

  it("reports cluster status as complete when all cards present", () => {
    const deck = makeDecklist([
      { count: 4, name: "Dragapult ex" },
      { count: 4, name: "Drakloak" },
      { count: 3, name: "Dusknoir" },
      { count: 4, name: "Rare Candy" },
    ]);
    const result = auditDeck(deck, testProfile);
    expect(result.clusterAnalysis[0].status).toBe("complete");
  });

  it("reports cluster status as partial when some cards missing", () => {
    const deck = makeDecklist([
      { count: 4, name: "Dragapult ex" },
      { count: 4, name: "Drakloak" },
      { count: 3, name: "Dusknoir" },
      // Rare Candy missing from cluster
    ]);
    const result = auditDeck(deck, testProfile);
    expect(result.clusterAnalysis[0].status).toBe("partial");
    expect(result.clusterAnalysis[0].missingCards[0].name).toBe("Rare Candy");
  });

  it("reports unusual cards not in profile", () => {
    const deck = makeDecklist([
      { count: 4, name: "Dragapult ex" },
      { count: 4, name: "Drakloak" },
      { count: 1, name: "Mew ex" }, // unusual tech
    ]);
    const result = auditDeck(deck, testProfile);
    expect(result.unusualCards.some((c) => c.name === "Mew ex")).toBe(true);
  });

  it("does not report basic energy as unusual", () => {
    const deck = makeDecklist([
      { count: 4, name: "Dragapult ex" },
      { count: 4, name: "Drakloak" },
      { count: 8, name: "Basic {P} Energy" },
    ]);
    const result = auditDeck(deck, testProfile);
    expect(result.unusualCards.some((c) => c.name.includes("Energy"))).toBe(false);
  });
});
