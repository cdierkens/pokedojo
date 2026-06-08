import { describe, expect, it } from "vitest";

import { combinedWeight, daysBetween, placementWeight, recencyWeight } from "./weighting.js";

describe("placementWeight", () => {
  it("returns 1.0 for 1st place", () => {
    expect(placementWeight(1)).toBeCloseTo(1.0);
  });

  it("returns ~0.431 for 4th place", () => {
    expect(placementWeight(4)).toBeCloseTo(0.431, 2);
  });

  it("returns ~0.315 for 8th place", () => {
    expect(placementWeight(8)).toBeCloseTo(0.315, 2);
  });

  it("returns ~0.125 for 256th place", () => {
    expect(placementWeight(256)).toBeCloseTo(0.125, 2);
  });

  it("returns 0 for placement < 1", () => {
    expect(placementWeight(0)).toBe(0);
    expect(placementWeight(-1)).toBe(0);
  });
});

describe("recencyWeight", () => {
  it("returns 1.0 for today (0 days)", () => {
    expect(recencyWeight(0, 60)).toBeCloseTo(1.0);
  });

  it("returns 0.5 at exactly one half-life (60 days)", () => {
    expect(recencyWeight(60, 60)).toBeCloseTo(0.5);
  });

  it("returns ~0.707 at 30 days with halfLife=60", () => {
    expect(recencyWeight(30, 60)).toBeCloseTo(0.707, 2);
  });

  it("returns ~0.25 at 120 days with halfLife=60", () => {
    expect(recencyWeight(120, 60)).toBeCloseTo(0.25, 2);
  });

  it("returns 1 for negative days (future tournaments)", () => {
    expect(recencyWeight(-10, 60)).toBe(1);
  });

  it("returns 0 for zero halfLife", () => {
    expect(recencyWeight(30, 0)).toBe(0);
  });
});

describe("combinedWeight", () => {
  it("combines placement and recency multiplicatively", () => {
    // 1st place (1.0) × today (1.0) = 1.0
    expect(combinedWeight(1, 0, 60)).toBeCloseTo(1.0);
  });

  it("4th place 60 days ago = 0.431 × 0.5 = 0.216", () => {
    expect(combinedWeight(4, 60, 60)).toBeCloseTo(0.216, 2);
  });
});

describe("daysBetween", () => {
  it("computes days between two ISO dates", () => {
    expect(daysBetween("2025-06-01", "2025-06-04")).toBeCloseTo(3);
  });

  it("returns 0 for same date", () => {
    expect(daysBetween("2025-06-01", "2025-06-01")).toBe(0);
  });

  it("returns 0 for reversed dates (no negative)", () => {
    expect(daysBetween("2025-06-04", "2025-06-01")).toBe(0);
  });
});
