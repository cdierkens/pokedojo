import { describe, expect, it } from "vitest";

import { FORMAT_RULES, FORMATS, isLegalPrinting, legalNamesFor, STANDARD_REG_MARK } from "./format.js";

describe("FORMAT_RULES", () => {
  it("declares every format", () => {
    expect(FORMATS).toEqual(["standard", "expanded", "glc"]);
    for (const f of FORMATS) expect(FORMAT_RULES[f].format).toBe(f);
  });

  it("standard starts at H", () => {
    expect(STANDARD_REG_MARK).toBe("H");
    expect(FORMAT_RULES.standard.regMarkMin).toBe("H");
  });
});

describe("isLegalPrinting", () => {
  it("accepts marks at or above the format minimum", () => {
    expect(isLegalPrinting({ name: "Pikachu ex", regulationMark: "H" }, "standard")).toBe(true);
    expect(isLegalPrinting({ name: "Pikachu ex", regulationMark: "J" }, "standard")).toBe(true);
  });

  it("rejects marks below the minimum", () => {
    expect(isLegalPrinting({ name: "Old", regulationMark: "G" }, "standard")).toBe(false);
  });

  it("rejects a null mark when the format requires one", () => {
    expect(isLegalPrinting({ name: "Charizard", regulationMark: null }, "standard")).toBe(false);
  });

  it("accepts a null mark when the format has no mark requirement", () => {
    expect(isLegalPrinting({ name: "Charizard", regulationMark: null }, "expanded")).toBe(true);
  });

  it("rejects banned names regardless of mark", () => {
    const rules = FORMAT_RULES.glc;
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
