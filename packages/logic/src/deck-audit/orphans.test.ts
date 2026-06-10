import { describe, expect, it } from "vitest";

import type { LabeledCluster } from "./types.js";

import { detectOrphans } from "./orphans.js";

function makeCluster(
  id: string,
  role: null | string,
  cards: { name: string; weightedInclusion: number }[],
): LabeledCluster {
  return {
    avgInclusion: 0.8,
    cards: cards.map((c) => ({
      avgCopies: 2,
      category: "trainer" as const,
      name: c.name,
      weightedInclusion: c.weightedInclusion,
    })),
    id,
    role,
  };
}

describe("detectOrphans", () => {
  it("returns empty when all key cluster cards are present", () => {
    const deckCards = new Map([
      ["Pidgeot ex", 2],
      ["Pidgey", 2],
      ["Rare Candy", 4],
    ]);
    const clusters = [
      makeCluster("evo-engine", "evolution search engine", [
        { name: "Rare Candy", weightedInclusion: 0.95 },
        { name: "Pidgeot ex", weightedInclusion: 0.9 },
        { name: "Pidgey", weightedInclusion: 0.9 },
      ]),
    ];

    const result = detectOrphans(deckCards, clusters);
    expect(result).toHaveLength(0);
  });

  it("detects orphan when key cluster partners are missing", () => {
    const deckCards = new Map([
      ["Rare Candy", 4],
      // Pidgeot ex and Pidgey missing
    ]);
    const clusters = [
      makeCluster("evo-engine", "evolution search engine", [
        { name: "Rare Candy", weightedInclusion: 0.95 },
        { name: "Pidgeot ex", weightedInclusion: 0.9 },
        { name: "Pidgey", weightedInclusion: 0.9 },
      ]),
    ];

    const result = detectOrphans(deckCards, clusters);
    expect(result).toHaveLength(1);
    expect(result[0].card).toBe("Rare Candy");
    expect(result[0].issue).toContain("Pidgeot ex");
    expect(result[0].issue).toContain("Pidgey");
  });

  it("ignores low-inclusion cluster cards as missing partners", () => {
    const deckCards = new Map([
      ["Boss's Orders", 3],
      ["Counter Catcher", 2],
      // "Prime Catcher" at 0.4 inclusion — not a key partner
    ]);
    const clusters = [
      makeCluster("gust-package", "gusting effects", [
        { name: "Boss's Orders", weightedInclusion: 0.95 },
        { name: "Counter Catcher", weightedInclusion: 0.8 },
        { name: "Prime Catcher", weightedInclusion: 0.4 }, // below threshold
      ]),
    ];

    const result = detectOrphans(deckCards, clusters);
    expect(result).toHaveLength(0); // Prime Catcher isn't a key partner
  });

  it("returns empty when no cluster cards are present (no partial match)", () => {
    const deckCards = new Map([
      ["Professor's Research", 4],
      ["Ultra Ball", 4],
    ]);
    const clusters = [
      makeCluster("disruption", "hand disruption", [
        { name: "Judge", weightedInclusion: 0.9 },
        { name: "Iono", weightedInclusion: 0.85 },
      ]),
    ];

    const result = detectOrphans(deckCards, clusters);
    expect(result).toHaveLength(0); // none present = not running this package, that's fine
  });

  it("flags each present card in a partial cluster", () => {
    const deckCards = new Map([
      ["Pidgey", 2],
      ["Rare Candy", 4],
      // Pidgeot ex missing
    ]);
    const clusters = [
      makeCluster("evo-engine", "evolution search engine", [
        { name: "Rare Candy", weightedInclusion: 0.95 },
        { name: "Pidgeot ex", weightedInclusion: 0.9 },
        { name: "Pidgey", weightedInclusion: 0.9 },
      ]),
    ];

    const result = detectOrphans(deckCards, clusters);
    expect(result).toHaveLength(2); // Both Rare Candy and Pidgey flagged
    expect(result.map((w) => w.card).sort()).toEqual(["Pidgey", "Rare Candy"]);
    expect(result[0].issue).toContain("Pidgeot ex");
  });

  it("uses cluster role in the warning message", () => {
    const deckCards = new Map([["Night Stretcher", 2]]);
    const clusters = [
      makeCluster("recovery", "resource recovery", [
        { name: "Night Stretcher", weightedInclusion: 0.9 },
        { name: "Pal Pad", weightedInclusion: 0.75 },
      ]),
    ];

    const result = detectOrphans(deckCards, clusters);
    expect(result).toHaveLength(1);
    expect(result[0].issue).toContain("resource recovery");
  });
});
