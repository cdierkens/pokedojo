import { describe, expect, it } from "vitest";

import { historyText, labelForState, logSavedState } from "./capture-status";

describe("labelForState", () => {
  it("maps overlay states to friendly labels", () => {
    expect(labelForState("InMatch").label).toBe("Watching for results");
    expect(labelForState("Results").label).toContain("save your battle log");
    expect(labelForState("Saved")).toEqual({ label: "Battle log saved", tone: "positive" });
    expect(labelForState("PermissionRequired").tone).toBe("critical");
  });
  it("maps stopped and waiting states", () => {
    expect(labelForState("Stopped")).toEqual({ label: "Stopped", tone: "secondary" });
    expect(labelForState("NoWindow").label).toBe("Waiting for the game");
    expect(labelForState("Dismissed").tone).toBe("caution");
  });
  it("falls back to the raw state for unknown values", () => {
    expect(labelForState("SomethingNew").label).toBe("SomethingNew");
  });
  it("falls back for Object.prototype keys", () => {
    expect(labelForState("toString").label).toBe("toString");
    expect(labelForState("toString").tone).toBe("secondary");
  });
});

describe("historyText", () => {
  it("appends the detail when present", () => {
    expect(historyText({ detail: "overlay window `capture-drawer` is unavailable", message: "Overlay window error" })).toBe(
      "Overlay window error — overlay window `capture-drawer` is unavailable",
    );
  });
  it("is just the message without a detail", () => {
    expect(historyText({ detail: null, message: "Battle log saved" })).toBe("Battle log saved");
  });
});

describe("logSavedState", () => {
  it("is true only for the saved overlay state", () => {
    expect(logSavedState("Saved")).toBe(true);
    expect(logSavedState("Results")).toBe(false);
    expect(logSavedState("InMatch")).toBe(false);
  });
});
