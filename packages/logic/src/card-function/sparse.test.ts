import { describe, expect, it } from "vitest";

import { tokenize } from "./sparse.js";

describe("tokenize", () => {
  it("drops tokens shorter than 3 characters", () => {
    expect(tokenize("ex hp")).toEqual([]);
  });

  it("drops stop words", () => {
    expect(tokenize("the not so if do")).toEqual([]);
  });

  it("keeps meaningful tokens", () => {
    expect(tokenize("heal damage")).toEqual(["heal", "damage"]);
  });

  it("matches the normalizer for apostrophes", () => {
    expect(tokenize("Boss's Orders")).toEqual(["boss", "orders"]);
  });

  it("is case-insensitive", () => {
    expect(tokenize("DARK Patch")).toEqual(["dark", "patch"]);
  });
});
