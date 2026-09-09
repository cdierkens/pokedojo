import { describe, expect, it } from "vitest";

import { SELF_HOSTED_SET_IDS } from "./on-disk.js";
import { cardImageUrlFromRef, LIVE_CODE_TO_TCGDEX_ID } from "./ref.js";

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

describe("LIVE_CODE_TO_TCGDEX_ID", () => {
  it("only maps to self-hosted set ids", () => {
    for (const tcgdexId of Object.values(LIVE_CODE_TO_TCGDEX_ID)) {
      expect(SELF_HOSTED_SET_IDS.has(tcgdexId)).toBe(true);
    }
  });

  it("covers every self-hosted set id (no missing bridge rows)", () => {
    expect(new Set(Object.values(LIVE_CODE_TO_TCGDEX_ID))).toEqual(SELF_HOSTED_SET_IDS);
  });
});
