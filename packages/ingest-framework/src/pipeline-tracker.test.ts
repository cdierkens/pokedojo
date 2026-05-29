import { describe, expect, it } from "vitest";

import { makePipelineUnitId, parsePipelineUnitId } from "./pipeline-tracker.js";

describe("makePipelineUnitId", () => {
  it("creates deterministic ID from components", () => {
    const id = makePipelineUnitId("run-abc", 0, "item-123");
    expect(id).toBe("run-abc:pass-0:item-123");
  });

  it("handles multi-digit pass indices", () => {
    const id = makePipelineUnitId("run-x", 12, "video-999");
    expect(id).toBe("run-x:pass-12:video-999");
  });

  it("preserves colons in runId", () => {
    const id = makePipelineUnitId("pipeline:decision-trainer:run-1", 1, "item-a");
    expect(id).toBe("pipeline:decision-trainer:run-1:pass-1:item-a");
  });
});

describe("parsePipelineUnitId", () => {
  it("parses valid unit ID back to components", () => {
    const result = parsePipelineUnitId("run-abc:pass-0:item-123");
    expect(result).toEqual({ itemId: "item-123", passIndex: 0, runId: "run-abc" });
  });

  it("handles multi-digit pass indices", () => {
    const result = parsePipelineUnitId("run-x:pass-12:video-999");
    expect(result).toEqual({ itemId: "video-999", passIndex: 12, runId: "run-x" });
  });

  it("handles colons in runId (greedy match)", () => {
    const result = parsePipelineUnitId("pipeline:decision-trainer:run-1:pass-1:item-a");
    expect(result).toEqual({
      itemId: "item-a",
      passIndex: 1,
      runId: "pipeline:decision-trainer:run-1",
    });
  });

  it("returns null for invalid format", () => {
    expect(parsePipelineUnitId("no-pass-here")).toBeNull();
    expect(parsePipelineUnitId("")).toBeNull();
    expect(parsePipelineUnitId("run:pass-abc:item")).toBeNull();
  });

  it("roundtrips with makePipelineUnitId", () => {
    const original = { itemId: "vid-42", passIndex: 2, runId: "run-xyz" };
    const unitId = makePipelineUnitId(original.runId, original.passIndex, original.itemId);
    const parsed = parsePipelineUnitId(unitId);
    expect(parsed).toEqual(original);
  });
});
