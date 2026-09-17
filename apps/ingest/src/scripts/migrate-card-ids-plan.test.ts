import { describe, expect, it } from "vitest";

import { planDocOps, planSetOps, remapEmbeddings } from "./migrate-card-ids-plan.js";

const map = new Map([
  ["SSP-076", "sv08-076"],
  ["sv08-077", "sv08-077"],
]);

describe("planDocOps", () => {
  it("copy phase writes the new doc and keeps the old one", () => {
    expect(planDocOps("copy", "SSP-076", { name: "Latias ex" }, map, () => false)).toEqual({
      ops: [{ data: { name: "Latias ex" }, docId: "sv08-076", type: "set" }],
      outcome: "rewritten",
    });
  });

  it("copy phase leaves an existing target untouched so newer normalizer output is not regressed", () => {
    expect(planDocOps("copy", "SSP-076", { name: "old" }, map, () => true)).toEqual({
      ops: [],
      outcome: "skipped",
    });
  });

  it("copy phase stamps cardId on dependent docs", () => {
    const plan = planDocOps("copy", "SSP-076", { cardId: "SSP-076" }, map, () => false, { stampCardId: true });
    expect(plan.ops).toEqual([{ data: { cardId: "sv08-076" }, docId: "sv08-076", type: "set" }]);
  });

  it("delete-old phase deletes only when the new doc exists", () => {
    expect(planDocOps("delete-old", "SSP-076", {}, map, () => true)).toEqual({
      ops: [{ docId: "SSP-076", type: "delete" }],
      outcome: "rewritten",
    });
    expect(planDocOps("delete-old", "SSP-076", {}, map, () => false)).toEqual({
      ops: [],
      outcome: "missing-target",
    });
  });

  it("skips already-keyed docs and reports unmapped ones", () => {
    expect(planDocOps("copy", "sv08-077", {}, map, () => false).outcome).toBe("skipped");
    expect(planDocOps("copy", "XXX-001", {}, map, () => false).outcome).toBe("unmapped");
  });
});

describe("planSetOps", () => {
  it("copies sets/{liveCode} to sets/{tcgdexId} and deletes only with a twin", () => {
    const data = { liveCode: "SSP", tcgdexId: "sv08" };
    expect(planSetOps("copy", "SSP", data, () => false)).toEqual({
      ops: [{ data, docId: "sv08", type: "set" }],
      outcome: "rewritten",
    });
    expect(planSetOps("delete-old", "SSP", data, () => true).ops).toEqual([{ docId: "SSP", type: "delete" }]);
    expect(planSetOps("delete-old", "SSP", data, () => false).outcome).toBe("missing-target");
    expect(planSetOps("copy", "sv08", data, () => false).outcome).toBe("skipped");
    expect(planSetOps("copy", "SSP", { liveCode: "SSP" }, () => false).outcome).toBe("unmapped");
  });
});

describe("remapEmbeddings", () => {
  it("rewrites keys, drops unmapped ones, counts each outcome", () => {
    const result = remapEmbeddings({ "SSP-076": [1], "sv08-077": [3], "XXX-001": [2] }, map);
    expect(result.vectors).toEqual({ "sv08-076": [1], "sv08-077": [3] });
    expect(result.counts).toEqual({ "missing-target": 0, rewritten: 1, skipped: 1, unmapped: 1 });
  });
});
