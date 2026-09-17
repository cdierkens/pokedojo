import { describe, expect, it } from "vitest";

import { SET_BY_LIVE_CODE, SET_CATALOG } from "../set-catalog/index.js";
import { cardImageUrlFromRef, cardImageUrlFromTcgdexId } from "./resolve.js";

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

  it("falls back to TCGdex for a legacy (non-self-hosted) live code", () => {
    expect(cardImageUrlFromRef({ collectorNumber: "123", setCode: "SIT" })).toBe(
      "https://assets.tcgdex.net/en/swsh/swsh12/123/high.webp",
    );
  });

  it("pads the TCGdex localId to the set's catalog width (swsh12 pads, xy7 does not)", () => {
    expect(cardImageUrlFromRef({ collectorNumber: "1", setCode: "SIT" })).toBe(
      "https://assets.tcgdex.net/en/swsh/swsh12/001/high.webp",
    );
    expect(cardImageUrlFromRef({ collectorNumber: "7", setCode: "AOR" })).toBe(
      "https://assets.tcgdex.net/en/xy/xy7/7/high.webp",
    );
  });

  it("uses the catalog era as the TCGdex serie and keeps promo ids verbatim", () => {
    expect(cardImageUrlFromRef({ collectorNumber: "XY01", setCode: "XYP" })).toBe(
      "https://assets.tcgdex.net/en/xy/xyp/XY01/high.webp",
    );
    expect(cardImageUrlFromRef({ collectorNumber: "1", setCode: "CEL" })).toBe(
      "https://assets.tcgdex.net/en/swsh/cel25/1/high.webp",
    );
  });
});

describe("cardImageUrlFromTcgdexId", () => {
  it("serves self-hosted sets from the bucket, padded to width 3", () => {
    expect(cardImageUrlFromTcgdexId("sv6-092")).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/sv06/092.jpg");
    expect(cardImageUrlFromTcgdexId("sv04.5-091")).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/sv04.5/091.jpg");
  });

  it("falls back to TCGdex for legacy sets", () => {
    expect(cardImageUrlFromTcgdexId("swsh12-123")).toBe("https://assets.tcgdex.net/en/swsh/swsh12/123/high.webp");
  });

  it("resolves canonical doc ids whose set id is not letters+digits", () => {
    expect(cardImageUrlFromTcgdexId("cel25cc-CC001")).toBe("https://assets.tcgdex.net/en/swsh/cel25cc/CC001/high.webp");
    expect(cardImageUrlFromTcgdexId("cel25-001")).toBe("https://assets.tcgdex.net/en/swsh/cel25/001/high.webp");
  });

  it("returns null when unparsable or the set is absent from the catalog", () => {
    expect(cardImageUrlFromTcgdexId("test-card")).toBeNull();
    expect(cardImageUrlFromTcgdexId("zz99-001")).toBeNull();
  });
});

describe("cardImageUrlFromRef against the set catalog", () => {
  it("serves every self-hosted set from the bucket and every other set from TCGdex", () => {
    for (const set of SET_CATALOG) {
      // Companion sets sharing a Live code (30th-c under 30th) are not Live-addressable.
      if (SET_BY_LIVE_CODE.get(set.liveCode)?.tcgdexId !== set.tcgdexId) continue;
      const url = cardImageUrlFromRef({ collectorNumber: "1", setCode: set.liveCode });
      if (set.selfHosted) {
        expect(url).toBe(`https://storage.googleapis.com/cdn.pokedojo.pro/${set.tcgdexId}/001.jpg`);
      } else {
        const localId = "1".padStart(set.paddingWidth, "0");
        expect(url).toBe(`https://assets.tcgdex.net/en/${set.era}/${set.tcgdexId}/${localId}/high.webp`);
      }
    }
  });

  it("pads image keys to width 3 for every self-hosted set (bucket layout, not catalog paddingWidth)", () => {
    for (const set of SET_CATALOG.filter((entry) => entry.selfHosted)) {
      expect(cardImageUrlFromRef({ collectorNumber: "7", setCode: set.liveCode })).toMatch(/\/007\.jpg$/);
    }
  });
});
