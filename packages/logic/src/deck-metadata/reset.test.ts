import { describe, expect, it } from "vitest";

import { resetFormatOnRulesetChange } from "./reset.js";

describe("resetFormatOnRulesetChange", () => {
  it("selects the current window when switching to Standard", () => {
    expect(resetFormatOnRulesetChange("expanded", "standard", "TEF-30C", "TEF-DLR")).toBe("TEF-DLR");
  });

  it("keeps Standard not set when no current window exists", () => {
    expect(resetFormatOnRulesetChange("expanded", "standard", null, null)).toBeNull();
  });

  it("clears the format when switching to a known non-Standard ruleset", () => {
    expect(resetFormatOnRulesetChange("standard", "expanded", "TEF-30C", "TEF-30C")).toBeNull();
    expect(resetFormatOnRulesetChange("standard", "glc", "TEF-30C", "TEF-30C")).toBeNull();
    expect(resetFormatOnRulesetChange("standard", "unlimited", "TEF-30C", "TEF-30C")).toBeNull();
  });

  it("preserves the current selection when switching to an open ruleset", () => {
    expect(resetFormatOnRulesetChange("standard", "trial", "TEF-30C", "TEF-30C")).toBe("TEF-30C");
    expect(resetFormatOnRulesetChange("standard", "__open", null, "TEF-30C")).toBeNull();
  });
});
