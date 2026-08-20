import { describe, expect, it } from "vitest";

import { cosineSimilarity } from "./cosine.js";

describe("cosineSimilarity", () => {
  it("returns 1 for identical vectors", () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 10);
  });

  it("returns 0 for orthogonal vectors", () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 10);
  });

  it("returns 0 when either vector is zero", () => {
    expect(cosineSimilarity([0, 0], [1, 2])).toBe(0);
  });

  it("handles different lengths by truncating to the shorter", () => {
    expect(cosineSimilarity([1, 1], [1, 1, 0])).toBeCloseTo(1, 10);
  });
});
