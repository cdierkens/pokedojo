import { describe, expect, it } from "vitest";

import {
  isLegalPrinting,
  legalNamesFor,
  POPULATED_RULESETS,
  RULESET_RULES,
  RULESETS,
  STANDARD_REG_MARK,
} from "./ruleset.js";

describe("RULESET_RULES", () => {
  it("declares every known ruleset", () => {
    expect(RULESETS).toEqual(["standard", "expanded", "glc", "unlimited"]);
    for (const ruleset of RULESETS) expect(RULESET_RULES[ruleset].ruleset).toBe(ruleset);
  });

  it("standard starts at H", () => {
    expect(STANDARD_REG_MARK).toBe("H");
    expect(RULESET_RULES.standard.regMarkMin).toBe("H");
  });

  it("unlimited has no banned names and no regulation-mark floor", () => {
    expect(RULESET_RULES.unlimited.regMarkMin).toBeNull();
    expect(RULESET_RULES.unlimited.bannedNames.size).toBe(0);
  });

  it("keeps only Standard as populated", () => {
    expect([...POPULATED_RULESETS]).toEqual(["standard"]);
  });
});

describe("isLegalPrinting", () => {
  it("accepts marks at or above the ruleset minimum", () => {
    expect(isLegalPrinting({ name: "Pikachu ex", regulationMark: "H" }, "standard")).toBe(true);
    expect(isLegalPrinting({ name: "Pikachu ex", regulationMark: "J" }, "standard")).toBe(true);
  });

  it("rejects marks below the minimum", () => {
    expect(isLegalPrinting({ name: "Old", regulationMark: "G" }, "standard")).toBe(false);
  });

  it("rejects a null mark when the ruleset requires one", () => {
    expect(isLegalPrinting({ name: "Charizard", regulationMark: null }, "standard")).toBe(false);
  });

  it("accepts a null mark when the ruleset has no mark requirement", () => {
    expect(isLegalPrinting({ name: "Charizard", regulationMark: null }, "expanded")).toBe(true);
    expect(isLegalPrinting({ name: "Charizard", regulationMark: null }, "unlimited")).toBe(true);
  });

  it("rejects banned names regardless of mark", () => {
    const rules = RULESET_RULES.glc;
    const banned = [...rules.bannedNames][0];
    if (banned === undefined) return;
    expect(isLegalPrinting({ name: banned, regulationMark: "J" }, "glc")).toBe(false);
  });
});

describe("legalNamesFor", () => {
  it("includes a name when any printing is legal", () => {
    const names = legalNamesFor(
      [
        { name: "Boss's Orders", regulationMark: "G" },
        { name: "Boss's Orders", regulationMark: "H" },
        { name: "Old Card", regulationMark: "F" },
      ],
      "standard",
    );
    expect(names.has("Boss's Orders")).toBe(true);
    expect(names.has("Old Card")).toBe(false);
  });
});
