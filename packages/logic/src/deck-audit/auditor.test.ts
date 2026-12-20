import { describe, expect, it } from "vitest";

import type { ParsedDecklist } from "../decklist/types.js";
import type { ArchetypeProfile } from "./types.js";

import { auditDeck } from "./auditor.js";

const testProfile: ArchetypeProfile = {
  archetype: "Dragapult ex",
  coreCards: [
    { avgCopies: 4, category: "pokemon", name: "Dragapult ex", weightedInclusion: 0.95 },
    { avgCopies: 4, category: "pokemon", name: "Drakloak", weightedInclusion: 0.92 },
  ],
  formatWindow: "2025-04-01/2026-06-01",
  lastUpdated: "2026-06-10",
  parentArchetype: "Dragapult",
  signatureCards: ["Dragapult ex"],
  totalWeightedLists: 100,
  variableCards: [
    { avgCopies: 2, inclusion: 0.73, name: "Rare Candy" },
    { avgCopies: 3, inclusion: 0.65, name: "Dusknoir" },
  ],
  variantName: "Dragapult ex",
};

const makeDecklist = (cards: { count: number; name: string }[]): ParsedDecklist => ({
  computedTotal: cards.reduce((sum, c) => sum + c.count, 0),
  errors: [],
  sections: [
    {
      declaredCount: cards.reduce((sum, c) => sum + c.count, 0),
      entries: cards.map((c) => ({
        count: c.count,
        name: c.name,
        ref: { collectorNumber: "1", setCode: "SVI" },
      })),
      type: "Pokémon",
    },
  ],
});

describe("auditDeck", () => {
  it("reports missing core cards", () => {
    const deck = makeDecklist([
      { count: 4, name: "Dragapult ex" },
    ]);
    const result = auditDeck(deck, testProfile, 1);
    expect(result.missingCore).toHaveLength(1);
    expect(result.missingCore[0]).toBe("Drakloak");
  });

  it("reports unusual cards not in profile", () => {
    const deck = makeDecklist([
      { count: 4, name: "Dragapult ex" },
      { count: 4, name: "Drakloak" },
      { count: 1, name: "Mew ex" },
    ]);
    const result = auditDeck(deck, testProfile, 1);
    expect(result.unusualCards.some((c) => c.name === "Mew ex")).toBe(true);
  });

  it("does not report basic energy as unusual", () => {
    const deck = makeDecklist([
      { count: 4, name: "Dragapult ex" },
      { count: 4, name: "Drakloak" },
      { count: 8, name: "Basic {P} Energy" },
    ]);
    const result = auditDeck(deck, testProfile, 1);
    expect(result.unusualCards.some((c) => c.name.includes("Energy"))).toBe(false);
  });

  it("does not report variable cards as unusual", () => {
    const deck = makeDecklist([
      { count: 4, name: "Dragapult ex" },
      { count: 4, name: "Drakloak" },
      { count: 3, name: "Dusknoir" },
    ]);
    const result = auditDeck(deck, testProfile, 1);
    expect(result.unusualCards.some((c) => c.name === "Dusknoir")).toBe(false);
  });

  it("includes orphans for pokemon not in core", () => {
    const deck = makeDecklist([
      { count: 4, name: "Dragapult ex" },
      { count: 4, name: "Drakloak" },
      { count: 1, name: "Mew ex" },
    ]);
    const result = auditDeck(deck, testProfile, 1);
    expect(result.orphans).toHaveLength(1);
    expect(result.orphans[0].card).toBe("Mew ex");
  });

  it("returns archetype name from variant", () => {
    const deck = makeDecklist([{ count: 4, name: "Dragapult ex" }]);
    const result = auditDeck(deck, testProfile, 0.5);
    expect(result.archetypeName).toBe("Dragapult ex");
    expect(result.matchScore).toBe(0.5);
  });
});
