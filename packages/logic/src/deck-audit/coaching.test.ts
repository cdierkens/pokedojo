import { describe, expect, it } from "vitest";

import type { AxisId, RadarScore } from "./types.js";

import { generateCoaching } from "./coaching.js";

const AXIS_DEFAULTS: readonly { axis: AxisId; label: string; link: string }[] = [
  { axis: "consistency-setup", label: "Consistency & Setup", link: "/academy/build/consistency-and-setup" },
  { axis: "disruption-control", label: "Disruption & Control", link: "/academy/build/disruption-and-control" },
  { axis: "draw-search", label: "Draw & Search", link: "/academy/build/draw-and-search" },
  { axis: "energy-accel", label: "Energy & Acceleration", link: "/academy/build/energy-and-acceleration" },
  { axis: "gust-targeting", label: "Gusting & Prize Targeting", link: "/academy/build/gusting-and-prize-targeting" },
  { axis: "recovery-tech", label: "Recovery & Tech", link: "/academy/build/recovery-and-tech" },
  { axis: "switching-mobility", label: "Switching & Mobility", link: "/academy/build/switching-and-mobility" },
];

function makeScores(overrides: Partial<Record<AxisId, number>> = {}): RadarScore[] {
  return AXIS_DEFAULTS.map(({ axis, label, link }) => ({
    academyLink: link,
    axis,
    label,
    rawScore: (overrides[axis] ?? 5) * 8,
    score: overrides[axis] ?? 5,
    topContributors: [],
  }));
}

describe("generateCoaching", () => {
  it("identifies strength when axes score above threshold", () => {
    const scores = makeScores({ "disruption-control": 8, "draw-search": 9 });
    const notes = generateCoaching(scores);
    const strengthNote = notes.find((n) => n.type === "strength");
    expect(strengthNote).toBeDefined();
    expect(strengthNote!.text).toContain("Draw & Search");
    expect(strengthNote!.text).toContain("Disruption & Control");
  });

  it("flags low draw-search as a gap (never acceptable)", () => {
    const scores = makeScores({ "draw-search": 2 });
    const notes = generateCoaching(scores);
    const suggestion = notes.find((n) => n.type === "suggestion" && n.relatedAxes.includes("draw-search"));
    expect(suggestion).toBeDefined();
    expect(suggestion!.text).toContain("draw and search is thin");
  });

  it("accepts low disruption when setup speed is high", () => {
    const scores = makeScores({
      "consistency-setup": 8,
      "disruption-control": 1,
      "draw-search": 7,
    });
    const notes = generateCoaching(scores);
    const tradeOff = notes.find((n) => n.type === "trade-off" && n.relatedAxes.includes("disruption-control"));
    expect(tradeOff).toBeDefined();
    expect(tradeOff!.text).toContain("speed and consistency");
  });

  it("flags low disruption as gap when setup is also low", () => {
    const scores = makeScores({
      "consistency-setup": 3,
      "disruption-control": 1,
      "draw-search": 4,
    });
    const notes = generateCoaching(scores);
    const suggestion = notes.find((n) => n.type === "suggestion" && n.relatedAxes.includes("disruption-control"));
    expect(suggestion).toBeDefined();
    expect(suggestion!.text).toContain("uncontested");
  });

  it("accepts low switching when recovery is present", () => {
    const scores = makeScores({ "recovery-tech": 6, "switching-mobility": 1 });
    const notes = generateCoaching(scores);
    const tradeOff = notes.find((n) => n.type === "trade-off" && n.relatedAxes.includes("switching-mobility"));
    expect(tradeOff).toBeDefined();
    expect(tradeOff!.text).toContain("recover");
  });

  it("flags all-moderate decks as lacking identity", () => {
    const scores = makeScores(); // all 5s
    const notes = generateCoaching(scores);
    const balanceNote = notes.find((n) => n.text.includes("balanced across all axes"));
    expect(balanceNote).toBeDefined();
    expect(balanceNote!.type).toBe("suggestion");
  });

  it("does not flag axes that score above the low threshold", () => {
    const scores = makeScores({ "switching-mobility": 4 }); // above threshold of 3
    const notes = generateCoaching(scores);
    const switchingNote = notes.find((n) => n.relatedAxes.includes("switching-mobility"));
    expect(switchingNote).toBeUndefined();
  });
});
