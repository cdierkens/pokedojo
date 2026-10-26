import { describe, expect, it } from "vitest";

import { normalizeFormatLabel, normalizeRulesetRef, rulesetLabel } from "./ruleset.js";

describe("rulesetLabel", () => {
  it("uses the canonical label for a known id", () => {
    expect(rulesetLabel({ id: "standard", label: "Anything else" })).toBe("Standard");
    expect(rulesetLabel({ id: "unlimited", label: null })).toBe("Unlimited");
  });

  it("uses the stored label for an open id", () => {
    expect(rulesetLabel({ id: "trial:regional-2026", label: "Regional 2026" })).toBe("Regional 2026");
  });

  it("falls back to the id when an open id has no usable label", () => {
    expect(rulesetLabel({ id: "trial:regional-2026", label: null })).toBe("trial:regional-2026");
    expect(rulesetLabel({ id: "trial:regional-2026", label: "" })).toBe("trial:regional-2026");
    expect(rulesetLabel({ id: "trial:regional-2026", label: "   " })).toBe("trial:regional-2026");
  });
});

describe("normalizeRulesetRef", () => {
  it("canonicalises known ids and labels", () => {
    expect(normalizeRulesetRef({ id: " Standard ", label: "Custom" })).toEqual({
      id: "standard",
      label: "Standard",
    });
  });

  it("preserves open ids and trims labels", () => {
    expect(normalizeRulesetRef({ id: " trial:2024-worlds-rematch ", label: " 2024 Worlds Rematch " })).toEqual({
      id: "trial:2024-worlds-rematch",
      label: "2024 Worlds Rematch",
    });
  });

  it("turns a blank open label into null", () => {
    expect(normalizeRulesetRef({ id: "trial:x", label: "   " })).toEqual({ id: "trial:x", label: null });
  });
});

describe("normalizeFormatLabel", () => {
  it("uppercases and trims a window-shaped label", () => {
    expect(normalizeFormatLabel(" tef-30c ")).toBe("TEF-30C");
    expect(normalizeFormatLabel("TEF-DLR")).toBe("TEF-DLR");
  });

  it("accepts a shape-valid label the catalog may not know yet", () => {
    expect(normalizeFormatLabel("pbl-1")).toBe("PBL-1");
  });

  it("rejects non-window shapes without catalog validation", () => {
    expect(normalizeFormatLabel("2026-standard")).toBeNull();
    expect(normalizeFormatLabel("TEF")).toBeNull();
    expect(normalizeFormatLabel("")).toBeNull();
  });
});
