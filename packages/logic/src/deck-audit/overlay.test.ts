import { describe, expect, it } from "vitest";

import type { CardRoleMap } from "./scorer.js";

import { computeOverlay } from "./overlay.js";

describe("computeOverlay", () => {
  it("scores a synthetic deck from archetype core cards", () => {
    const coreCards = [
      { avgCopies: 4, category: "trainer" as const, id: "ASC-264", name: "Ultra Ball", weightedInclusion: 0.99 },
      { avgCopies: 3, category: "trainer" as const, id: "ASC-256", name: "Boss's Orders", weightedInclusion: 0.95 },
      { avgCopies: 4, category: "trainer" as const, id: "POR-71", name: "Crushing Hammer", weightedInclusion: 0.8 },
    ];

    const roleMap: CardRoleMap = new Map([
      ["ASC-256", [{ axis: "gust-targeting", strength: 10 }]],
      ["ASC-264", [{ axis: "draw-search", strength: 8 }, { axis: "consistency-setup", strength: 6 }]],
      ["POR-71", [{ axis: "disruption-control", strength: 7 }]],
    ]);

    const result = computeOverlay(coreCards, roleMap);

    expect(result).toHaveLength(7);

    const drawSearch = result.find((s) => s.axis === "draw-search");
    expect(drawSearch).toBeDefined();
    expect(drawSearch!.rawScore).toBeGreaterThan(0);

    const gust = result.find((s) => s.axis === "gust-targeting");
    expect(gust).toBeDefined();
    expect(gust!.rawScore).toBeGreaterThan(0);

    const disruption = result.find((s) => s.axis === "disruption-control");
    expect(disruption).toBeDefined();
    expect(disruption!.rawScore).toBeGreaterThan(0);
  });

  it("returns all zeros when no core cards have roles", () => {
    const coreCards = [
      { avgCopies: 4, category: "pokemon" as const, id: "SYN-0", name: "Unknown Mon", weightedInclusion: 0.99 },
    ];
    const roleMap: CardRoleMap = new Map(); // empty — no classifications

    const result = computeOverlay(coreCards, roleMap);

    expect(result).toHaveLength(7);
    expect(result.every((s) => s.rawScore === 0)).toBe(true);
  });

  it("rounds avgCopies to whole numbers for the synthetic deck", () => {
    const coreCards = [
      { avgCopies: 3.7, category: "trainer" as const, id: "ASC-264", name: "Ultra Ball", weightedInclusion: 0.99 },
    ];
    const roleMap: CardRoleMap = new Map([
      ["ASC-264", [{ axis: "draw-search", strength: 8 }]],
    ]);

    const result = computeOverlay(coreCards, roleMap);

    // 3.7 rounds to 4, so rawScore = 4 * 8 = 32
    const drawSearch = result.find((s) => s.axis === "draw-search");
    expect(drawSearch!.rawScore).toBe(32);
  });

  it("keeps multi-hyphen promo ids intact so role lookups match", () => {
    const coreCards = [
      { avgCopies: 2, category: "pokemon" as const, id: "PR-SV-165", name: "Flutter Mane ex", weightedInclusion: 0.9 },
    ];
    // Role map keyed by the exact card id — must stay "PR-SV-165" end to end.
    const roleMap: CardRoleMap = new Map([
      ["PR-SV-165", [{ axis: "draw-search", strength: 8 }]],
    ]);

    const result = computeOverlay(coreCards, roleMap);

    const drawSearch = result.find((s) => s.axis === "draw-search");
    expect(drawSearch!.rawScore).toBe(16);
  });
});
