import { describe, expect, it } from "vitest";

import { buildCardNameIndex, CARD_NAME_SUGGESTION_LIMIT, suggestCardNames } from "./names.js";

describe("buildCardNameIndex", () => {
  it("trims, drops blanks, dedupes normalized names, and sorts alphabetically", () => {
    expect(
      buildCardNameIndex([
        { name: "  Ultra Ball  " },
        { name: "" },
        { name: "Professor's Research" },
        { name: "Professors Research" },
        { name: "Pokémon Catcher" },
        { name: "Grass Energy" },
      ]),
    ).toEqual(["Grass Energy", "Pokémon Catcher", "Professor's Research", "Ultra Ball"]);
  });
});

describe("suggestCardNames", () => {
  const names = ["Ultra Ball", "Ultra Ball ex", "Nest Ball", "Professor's Research", "Pokémon Catcher", "Grass Energy"];

  it("requires two normalized characters and caps results", () => {
    expect(suggestCardNames(names, "u")).toEqual([]);
    expect(suggestCardNames(names, "!")).toEqual([]);
    expect(suggestCardNames(["Aaa", "Aab", "Aac", "Aad", "Aae", "Aaf", "Aag", "Aah", "Aai", "Aaj"], "aa")).toHaveLength(8);
    expect(CARD_NAME_SUGGESTION_LIMIT).toBe(8);
  });

  it("ranks prefix matches before substring matches", () => {
    expect(suggestCardNames(names, "ball")).toEqual(["Nest Ball", "Ultra Ball", "Ultra Ball ex"]);
    expect(suggestCardNames(names, "ultra ball")).toEqual(["Ultra Ball", "Ultra Ball ex"]);
  });

  it("matches accent and apostrophe folded queries and preserves display names", () => {
    expect(suggestCardNames(names, "professors")).toEqual(["Professor's Research"]);
    expect(suggestCardNames(names, "pokemon")).toEqual(["Pokémon Catcher"]);
    expect(suggestCardNames(["Farfetch'd"], "farfetchd")).toEqual(["Farfetch'd"]);
  });

  it("respects an explicit limit and does not mutate input", () => {
    const input = [...names];
    expect(suggestCardNames(input, "ball", 2)).toEqual(["Nest Ball", "Ultra Ball"]);
    expect(input).toEqual(names);
  });
});
