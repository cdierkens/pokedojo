import { describe, expect, it } from "vitest";

import { DEFAULT_WEIGHTS, fuseScore, weightsForTilt } from "./fusion.js";
import { sparseTokenScore, tokenize } from "./sparse.js";

describe("sparseTokenScore", () => {
  it("scores full overlap as 1", () => {
    expect(sparseTokenScore(["dark", "patch"], tokenize("dark patch"))).toBe(1);
  });

  it("scores partial overlap", () => {
    expect(sparseTokenScore(["dark", "patch"], tokenize("energy patch"))).toBeCloseTo(0.5);
  });

  it("returns 0 when no query tokens", () => {
    expect(sparseTokenScore(["dark"], [])).toBe(0);
  });
});

describe("fusion", () => {
  it("computes a weighted average over present modalities", () => {
    const score = fuseScore({ dense: 1, structured: 0.5 }, DEFAULT_WEIGHTS);
    // (0.4*1 + 0.3*0.5) / (0.4 + 0.3)
    expect(score).toBeCloseTo((0.4 + 0.15) / 0.7, 10);
  });

  it("tilt boosts the dominant modality's weight", () => {
    const w = weightsForTilt("dense");
    expect(w.dense).toBeCloseTo(0.6, 10);
    expect(w.sparse).toBe(DEFAULT_WEIGHTS.sparse);
  });

  it("returns 0 with no modalities", () => {
    expect(fuseScore({}, DEFAULT_WEIGHTS)).toBe(0);
  });
});
