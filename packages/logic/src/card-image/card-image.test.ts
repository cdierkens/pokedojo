import { describe, expect, it } from "vitest";

import { parseTcgdexCardId } from "./tcgdex.js";
import { CARD_IMAGE_CDN_BASE, cardImageUrl } from "./url.js";

describe("CARD_IMAGE_CDN_BASE", () => {
  it("points at the self-hosted CDN", () => {
    expect(CARD_IMAGE_CDN_BASE).toBe("https://cdn.pokedojo.pro");
  });
});

describe("cardImageUrl", () => {
  it("builds {base}/{setId}/{paddedLocalId}.jpg", () => {
    expect(cardImageUrl("sv08", "76")).toBe("https://cdn.pokedojo.pro/sv08/076.jpg");
    expect(cardImageUrl("sv06", "92")).toBe("https://cdn.pokedojo.pro/sv06/092.jpg");
    expect(cardImageUrl("me01", "114")).toBe("https://cdn.pokedojo.pro/me01/114.jpg");
  });

  it("pads to width 3 by default", () => {
    expect(cardImageUrl("sv10", "189")).toBe("https://cdn.pokedojo.pro/sv10/189.jpg");
    expect(cardImageUrl("sv03.5", "62")).toBe("https://cdn.pokedojo.pro/sv03.5/062.jpg");
  });

  it("keeps non-numeric localIds verbatim", () => {
    expect(cardImageUrl("svp", "SV001")).toBe("https://cdn.pokedojo.pro/svp/SV001.jpg");
  });
});

describe("parseTcgdexCardId", () => {
  it("parses sv/N sets and pads the numeric set part to 2, keeping the collector number raw", () => {
    expect(parseTcgdexCardId("sv6-092")).toEqual({ setId: "sv06", localId: "092" });
    expect(parseTcgdexCardId("sv10-189")).toEqual({ setId: "sv10", localId: "189" });
    expect(parseTcgdexCardId("sv6-92")).toEqual({ setId: "sv06", localId: "92" });
  });

  it("parses swsh sets with an already-2-digit numeric part unchanged", () => {
    expect(parseTcgdexCardId("swsh12-123")).toEqual({ setId: "swsh12", localId: "123" });
  });

  it("parses me sets", () => {
    expect(parseTcgdexCardId("me2-93")).toEqual({ setId: "me02", localId: "93" });
  });

  it("returns null for malformed ids", () => {
    expect(parseTcgdexCardId("not-an-id")).toBeNull();
    expect(parseTcgdexCardId("sv6")).toBeNull();
  });
});
