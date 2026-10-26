import { describe, expect, it } from "vitest";

import { computeIndexerPlan } from "./indexer-plan.js";

describe("computeIndexerPlan", () => {
  it("selects legal cards missing from each index independently", () => {
    const plan = computeIndexerPlan({
      classifiedIds: new Set(["A", "B"]),
      embeddedIds: new Set(["A", "C"]),
      legalIds: ["A", "B", "C", "D"],
    });
    expect(plan.toClassify).toEqual(["C", "D"]);
    expect(plan.toEmbed).toEqual(["B", "D"]);
  });

  it("ignores rotated-out ids present in the indexes", () => {
    const plan = computeIndexerPlan({
      classifiedIds: new Set(["OLD"]),
      embeddedIds: new Set(["OLD"]),
      legalIds: ["A"],
    });
    expect(plan.toClassify).toEqual(["A"]);
    expect(plan.toEmbed).toEqual(["A"]);
  });

  it("is a no-op when everything is indexed", () => {
    const plan = computeIndexerPlan({ classifiedIds: new Set(["A"]), embeddedIds: new Set(["A"]), legalIds: ["A"] });
    expect(plan.toClassify).toEqual([]);
    expect(plan.toEmbed).toEqual([]);
  });
});
