import { describe, expect, it } from "vitest";

import type { ParsedDecklist } from "../decklist/types.js";
import type { CardRoleMap } from "./scorer.js";

import { AXIS_CONFIG, scoreDeck } from "./scorer.js";

const mockDecklist: ParsedDecklist = {
  computedTotal: 60,
  errors: [],
  sections: [
    {
      declaredCount: 10,
      entries: [
        { count: 4, name: "Dreepy", ref: { collectorNumber: "247", setCode: "ASC" } },
        { count: 4, name: "Drakloak", ref: { collectorNumber: "248", setCode: "ASC" } },
        { count: 2, name: "Dragapult ex", ref: { collectorNumber: "130", setCode: "TWM" } },
      ],
      type: "Pokémon",
    },
    {
      declaredCount: 13,
      entries: [
        { count: 4, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } },
        { count: 4, name: "Buddy-Buddy Poffin", ref: { collectorNumber: "223", setCode: "TWM" } },
        { count: 3, name: "Boss's Orders", ref: { collectorNumber: "256", setCode: "ASC" } },
        { count: 4, name: "Crushing Hammer", ref: { collectorNumber: "71", setCode: "POR" } },
        { count: 1, name: "Judge", ref: { collectorNumber: "222", setCode: "DRI" } },
        { count: 2, name: "Night Stretcher", ref: { collectorNumber: "251", setCode: "SSP" } },
      ],
      type: "Trainer",
    },
    {
      declaredCount: 3,
      entries: [
        { count: 3, name: "Basic {P} Energy", ref: { collectorNumber: "7", setCode: "MEE" } },
      ],
      type: "Energy",
    },
  ],
};

// Card-ID-keyed role map (the new correct way)
const mockRoleMap: CardRoleMap = new Map([
  ["ASC-256", [{ axis: "gust-targeting", strength: 10 }]],        // Boss's Orders
  ["ASC-264", [{ axis: "draw-search", strength: 5 }, { axis: "consistency-setup", strength: 8 }]], // Ultra Ball
  ["DRI-222", [{ axis: "draw-search", strength: 6 }, { axis: "disruption-control", strength: 7 }]], // Judge
  ["POR-71", [{ axis: "disruption-control", strength: 7 }]],      // Crushing Hammer
  ["SSP-251", [{ axis: "recovery-tech", strength: 8 }]],          // Night Stretcher
  ["TWM-223", [{ axis: "consistency-setup", strength: 9 }, { axis: "draw-search", strength: 3 }]], // Buddy-Buddy Poffin
]);

describe("scoreDeck", () => {
  it("returns 7 axis scores", () => {
    const scores = scoreDeck(mockDecklist, mockRoleMap);
    expect(scores).toHaveLength(7);
  });

  it("returns scores for all defined axes", () => {
    const scores = scoreDeck(mockDecklist, mockRoleMap);
    const axisIds = scores.map((s) => s.axis);
    for (const [axisId] of AXIS_CONFIG) {
      expect(axisIds).toContain(axisId);
    }
  });

  it("computes draw-search score from Ultra Ball and Judge", () => {
    const scores = scoreDeck(mockDecklist, mockRoleMap);
    const drawSearch = scores.find((s) => s.axis === "draw-search");
    expect(drawSearch).toBeDefined();
    // Ultra Ball: 4 copies × 5 strength = 20
    // Buddy-Buddy Poffin: 4 copies × 3 strength = 12
    // Judge: 1 copy × 6 strength = 6
    // Raw = 38, benchmark = 80, normalized = 38/80 × 10 = 4.75
    expect(drawSearch!.rawScore).toBe(38);
    expect(drawSearch!.score).toBeCloseTo(4.8, 0);
  });

  it("computes disruption score from Crushing Hammer and Judge", () => {
    const scores = scoreDeck(mockDecklist, mockRoleMap);
    const disruption = scores.find((s) => s.axis === "disruption-control");
    expect(disruption).toBeDefined();
    // Crushing Hammer: 4 × 7 = 28
    // Judge: 1 × 7 = 7
    // Raw = 35, benchmark = 50, normalized = 35/50 × 10 = 7.0
    expect(disruption!.rawScore).toBe(35);
    expect(disruption!.score).toBe(7);
  });

  it("computes gust score from Boss's Orders", () => {
    const scores = scoreDeck(mockDecklist, mockRoleMap);
    const gust = scores.find((s) => s.axis === "gust-targeting");
    expect(gust).toBeDefined();
    // Boss's Orders: 3 × 10 = 30, benchmark = 35, normalized = 30/35 × 10 = 8.57
    expect(gust!.rawScore).toBe(30);
    expect(gust!.score).toBeCloseTo(8.6, 0);
  });

  it("includes top contributors per axis", () => {
    const scores = scoreDeck(mockDecklist, mockRoleMap);
    const disruption = scores.find((s) => s.axis === "disruption-control");
    expect(disruption!.topContributors[0]).toBe("Crushing Hammer");
    expect(disruption!.topContributors[1]).toBe("Judge");
  });

  it("caps score at 10", () => {
    // Give cards extremely high strength to exceed benchmark (keyed by card ID)
    const overpoweredRoleMap: CardRoleMap = new Map([
      ["ASC-256", [{ axis: "recovery-tech", strength: 10 }]],  // Boss's Orders
      ["ASC-264", [{ axis: "recovery-tech", strength: 10 }]],  // Ultra Ball
      ["POR-71", [{ axis: "recovery-tech", strength: 10 }]],   // Crushing Hammer
      ["TWM-223", [{ axis: "recovery-tech", strength: 10 }]],  // Buddy-Buddy Poffin
    ]);
    const scores = scoreDeck(mockDecklist, overpoweredRoleMap);
    const recovery = scores.find((s) => s.axis === "recovery-tech");
    // 3×10 + 4×10 + 4×10 + 4×10 = 150, benchmark 30, would be 50 but capped at 10
    expect(recovery!.score).toBe(10);
  });

  it("returns 0 for axes with no contributing cards", () => {
    const scores = scoreDeck(mockDecklist, mockRoleMap);
    const switching = scores.find((s) => s.axis === "switching-mobility");
    expect(switching!.score).toBe(0);
    expect(switching!.rawScore).toBe(0);
  });

  it("includes academy links", () => {
    const scores = scoreDeck(mockDecklist, mockRoleMap);
    const drawSearch = scores.find((s) => s.axis === "draw-search");
    expect(drawSearch!.academyLink).toBe("/academy/build/draw-and-search");
  });
});
