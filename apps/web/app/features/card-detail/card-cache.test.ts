import type { CardFace } from "@pokedojo/logic";

import { beforeEach, describe, expect, it } from "vitest";

import { cardCacheKey, clearCache, getCachedCard, setCachedCard } from "./card-cache";

const CARD: CardFace = {
  abilities: null,
  attacks: null,
  effect: null,
  energyType: null,
  evolveFrom: null,
  hp: 330,
  image: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: null,
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: null,
};

describe("card-cache", () => {
  beforeEach(() => {
    clearCache();
  });

  it("keys cards by setCode-collectorNumber", () => {
    expect(cardCacheKey({ collectorNumber: "76", setCode: "SSP" })).toBe("SSP-76");
  });

  it("keys promo cards by their raw non-numeric collector number", () => {
    expect(cardCacheKey({ collectorNumber: "TG017", setCode: "SVP" })).toBe("SVP-TG017");
  });

  it("returns null for an unknown key", () => {
    expect(getCachedCard("SSP-76")).toBeNull();
  });

  it("stores and retrieves a card", () => {
    setCachedCard("SSP-76", CARD);
    expect(getCachedCard("SSP-76")).toEqual(CARD);
  });
});
