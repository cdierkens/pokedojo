import { describe, expect, it } from "vitest";

import { SET_CATALOG } from "../set-catalog/index.js";
import { cardImageUrlFromRef } from "./ref.js";

describe("cardImageUrlFromRef", () => {
  it("derives the CDN URL for a self-hosted set from a ref", () => {
    expect(cardImageUrlFromRef({ collectorNumber: "76", setCode: "SSP" })).toBe(
      "https://storage.googleapis.com/cdn.pokedojo.pro/sv08/076.jpg",
    );
  });

  it("pads numeric collector numbers to width 3", () => {
    expect(cardImageUrlFromRef({ collectorNumber: "95", setCode: "TWM" })).toBe(
      "https://storage.googleapis.com/cdn.pokedojo.pro/sv06/095.jpg",
    );
  });

  it("keeps non-numeric collector numbers verbatim", () => {
    expect(
      cardImageUrlFromRef({ collectorNumber: "TG017", setCode: "SVP" }),
    ).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/svp/TG017.jpg");
  });

  it("returns null for an unknown live code", () => {
    expect(
      cardImageUrlFromRef({ collectorNumber: "1", setCode: "NOTASET" }),
    ).toBeNull();
  });

  it("returns null for a legacy (non-self-hosted) live code", () => {
    expect(
      cardImageUrlFromRef({ collectorNumber: "1", setCode: "SWSH" }),
    ).toBeNull();
  });
});

describe("cardImageUrlFromRef against the set catalog", () => {
  it("resolves every self-hosted catalog set and no legacy set", () => {
    for (const set of SET_CATALOG) {
      const url = cardImageUrlFromRef({ collectorNumber: "1", setCode: set.liveCode });
      if (set.selfHosted) {
        expect(url).toBe(`https://storage.googleapis.com/cdn.pokedojo.pro/${set.tcgdexId}/001.jpg`);
      } else {
        expect(url).toBeNull();
      }
    }
  });

  it("pads image keys to width 3 for every self-hosted set (bucket layout, not catalog paddingWidth)", () => {
    for (const set of SET_CATALOG.filter((entry) => entry.selfHosted)) {
      expect(cardImageUrlFromRef({ collectorNumber: "7", setCode: set.liveCode })).toMatch(/\/007\.jpg$/);
    }
  });
});
