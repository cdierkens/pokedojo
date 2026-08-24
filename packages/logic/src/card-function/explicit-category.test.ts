import { describe, expect, it } from "vitest";

import { extractExplicitCategory, normalizeCategory, stripCategoryWords } from "./explicit-category.js";

describe("extractExplicitCategory", () => {
  it("detects an explicitly-named pokemon category", () => {
    expect(extractExplicitCategory("pokemon card draw")).toBe("pokemon");
  });

  it("is case-insensitive and handles the accented spelling", () => {
    expect(extractExplicitCategory("Pokémon that draw")).toBe("pokemon");
  });

  it("detects trainer and its sub-kinds", () => {
    expect(extractExplicitCategory("trainer that draws")).toBe("trainer");
    expect(extractExplicitCategory("supporter that draws")).toBe("trainer");
    expect(extractExplicitCategory("item that searches")).toBe("trainer");
  });

  it("returns undefined when no category is named", () => {
    expect(extractExplicitCategory("draw cards")).toBeUndefined();
    expect(extractExplicitCategory("heal a big ex")).toBeUndefined();
  });

  it("does not treat a lock target as a trainer category", () => {
    expect(extractExplicitCategory("item lock")).toBeUndefined();
    expect(extractExplicitCategory("tool lock")).toBeUndefined();
    expect(extractExplicitCategory("supporter lock")).toBeUndefined();
    expect(extractExplicitCategory("items lock")).toBeUndefined();
  });
});

describe("stripCategoryWords", () => {
  it("removes the category word from free text", () => {
    expect(stripCategoryWords("pokemon card draw", "pokemon")).toBe("card draw");
  });

  it("leaves text untouched when the category word is absent", () => {
    expect(stripCategoryWords("card draw", "pokemon")).toBe("card draw");
  });
});

describe("normalizeCategory", () => {
  it("maps trainer sub-kinds and accented spellings to the canonical union", () => {
    expect(normalizeCategory("supporter")).toBe("trainer");
    expect(normalizeCategory("Item")).toBe("trainer");
    expect(normalizeCategory("pokémon")).toBe("pokemon");
    expect(normalizeCategory("energy")).toBe("energy");
  });

  it("returns undefined for null or unknown values", () => {
    expect(normalizeCategory(null)).toBeUndefined();
    expect(normalizeCategory(undefined)).toBeUndefined();
    expect(normalizeCategory("not-a-category")).toBeUndefined();
  });
});
