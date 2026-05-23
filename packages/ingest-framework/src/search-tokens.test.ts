import { describe, expect, it } from "vitest";

import { generateSearchTokens } from "./search-tokens.js";

describe("generateSearchTokens", () => {
  it("generates tokens from card name", () => {
    const tokens = generateSearchTokens(
      { name: "Charizard ex" },
      "Obsidian Flames"
    );
    expect(tokens).toContain("charizard");
    expect(tokens).toContain("ex");
  });

  it("generates tokens from set name", () => {
    const tokens = generateSearchTokens(
      { name: "Pikachu" },
      "Surging Sparks"
    );
    expect(tokens).toContain("surging");
    expect(tokens).toContain("sparks");
  });

  it("includes category", () => {
    const tokens = generateSearchTokens(
      { category: "Trainer", name: "Boss's Orders" },
      "Paldea Evolved"
    );
    expect(tokens).toContain("trainer");
  });

  it("includes types", () => {
    const tokens = generateSearchTokens(
      { name: "Charizard", types: ["Fire"] },
      "Test Set"
    );
    expect(tokens).toContain("fire");
  });

  it("includes subtypes", () => {
    const tokens = generateSearchTokens(
      { name: "Rare Candy", subtypes: ["Item"] },
      "Test Set"
    );
    expect(tokens).toContain("item");
  });

  it("deduplicates tokens", () => {
    const tokens = generateSearchTokens(
      { name: "Fire Energy", types: ["Fire"] },
      "Fire Set"
    );
    const fireCount = tokens.filter((t) => t === "fire").length;
    expect(fireCount).toBe(1);
  });

  it("filters out single-character words", () => {
    const tokens = generateSearchTokens(
      { name: "Charizard V" },
      "Test"
    );
    // "V" is 1 char, should be excluded
    expect(tokens).not.toContain("v");
  });

  it("handles hyphenated names", () => {
    const tokens = generateSearchTokens(
      { name: "Ice Rider Calyrex-VMAX" },
      "Chilling Reign"
    );
    expect(tokens).toContain("ice");
    expect(tokens).toContain("rider");
    expect(tokens).toContain("calyrex");
    expect(tokens).toContain("vmax");
  });
});
