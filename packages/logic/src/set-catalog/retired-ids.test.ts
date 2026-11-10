import { describe, expect, it } from "vitest";

import { isRetiredSetId, RETIRED_SET_IDS } from "./retired-ids.js";

describe("RETIRED_SET_IDS", () => {
  it("lists the four Trainer Gallery ids TCGdex renamed on 2026-10-02", () => {
    expect([...RETIRED_SET_IDS].sort()).toEqual(["swsh10.5tg", "swsh11.5tg", "swsh12.5tg", "swsh9.5tg"]);
  });

  it("has no duplicates", () => {
    expect(new Set(RETIRED_SET_IDS).size).toBe(RETIRED_SET_IDS.length);
  });
});

describe("isRetiredSetId", () => {
  it("recognises a retired id", () => {
    expect(isRetiredSetId("swsh12.5tg")).toBe(true);
  });

  it("does not retire the replacement id", () => {
    expect(isRetiredSetId("swsh12tg")).toBe(false);
  });

  it("does not retire an unrelated set", () => {
    expect(isRetiredSetId("me06")).toBe(false);
  });
});
