import { describe, expect, it } from "vitest";

import { labelForState } from "./capture-status";

describe("labelForState", () => {
  it("maps key engine states to friendly labels", () => {
    expect(labelForState("Watching").label).toBe("Watching for results");
    expect(labelForState("AwaitingNextMatch").label).toContain("Resting");
    expect(labelForState("PermissionRequired").tone).toBe("critical");
    expect(labelForState("Captured").tone).toBe("positive");
  });
  it("maps running/stopped pseudo-states", () => {
    expect(labelForState("Running").label).toBe("Running");
    expect(labelForState("Stopped").label).toBe("Stopped");
  });
  it("falls back to the raw state for unknown values", () => {
    expect(labelForState("SomethingNew").label).toBe("SomethingNew");
  });
});