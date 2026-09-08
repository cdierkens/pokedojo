import { describe, expect, it } from "vitest";

import { deriveOnDiskSetCode, parseSourceFile } from "./on-disk.js";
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
    expect(parseTcgdexCardId("sv6-092")).toEqual({ localId: "092", setId: "sv06" });
    expect(parseTcgdexCardId("sv10-189")).toEqual({ localId: "189", setId: "sv10" });
    expect(parseTcgdexCardId("sv6-92")).toEqual({ localId: "92", setId: "sv06" });
  });

  it("parses swsh sets with an already-2-digit numeric part unchanged", () => {
    expect(parseTcgdexCardId("swsh12-123")).toEqual({ localId: "123", setId: "swsh12" });
  });

  it("parses me sets", () => {
    expect(parseTcgdexCardId("me2-93")).toEqual({ localId: "93", setId: "me02" });
  });

  it("returns null for malformed ids", () => {
    expect(parseTcgdexCardId("not-an-id")).toBeNull();
    expect(parseTcgdexCardId("sv6")).toBeNull();
  });
});

describe("deriveOnDiskSetCode", () => {
  it("strips a single leading zero from the numeric part", () => {
    expect(deriveOnDiskSetCode("sv01")).toBe("sv1");
    expect(deriveOnDiskSetCode("me01")).toBe("me1");
    expect(deriveOnDiskSetCode("sv10")).toBe("sv10");
  });

  it("converts . to - in special set ids", () => {
    expect(deriveOnDiskSetCode("sv03.5")).toBe("sv3-5");
    expect(deriveOnDiskSetCode("me02.5")).toBe("me2-5");
    expect(deriveOnDiskSetCode("sv08.5")).toBe("sv8-5");
  });

  it("applies the 4 overrides", () => {
    expect(deriveOnDiskSetCode("svp")).toBe("svbsp");
    expect(deriveOnDiskSetCode("mep")).toBe("mebsp");
    expect(deriveOnDiskSetCode("sv10.5b")).toBe("zsv10-5");
    expect(deriveOnDiskSetCode("sv10.5w")).toBe("rsv10-5");
  });

  it("leaves already-canonical codes alone", () => {
    expect(deriveOnDiskSetCode("sve")).toBe("sve");
    expect(deriveOnDiskSetCode("mee")).toBe("mee");
  });
});

describe("parseSourceFile (modern _en_ folders)", () => {
  it("parses main sv/me files, stripping _std and -N noise", () => {
    expect(parseSourceFile("surging-sparks", "sv8_en_149_std.jpg")).toEqual({ tcgdexId: "sv08", localId: "149" });
    expect(parseSourceFile("scarlet-violet", "sv1_en_068-1.jpg")).toEqual({ tcgdexId: "sv01", localId: "068" });
    expect(parseSourceFile("151", "sv3-5_en_062_std.jpg")).toEqual({ tcgdexId: "sv03.5", localId: "062" });
    expect(parseSourceFile("mega-evolution", "me1_en_105_std.jpg")).toEqual({ tcgdexId: "me01", localId: "105" });
    expect(parseSourceFile("ascended-heroes", "me2-5_en_264_std.jpg")).toEqual({ tcgdexId: "me02.5", localId: "264" });
  });

  it("handles the four override folders", () => {
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_063_std.jpg")).toEqual({ tcgdexId: "svp", localId: "063" });
    expect(parseSourceFile("mega-evolution-promos", "mebsp_en_003_std.jpg")).toEqual({ tcgdexId: "mep", localId: "003" });
    expect(parseSourceFile("black-bolt", "zsv10-5_en_071_std.jpg")).toEqual({ tcgdexId: "sv10.5b", localId: "071" });
    expect(parseSourceFile("white-flare", "rsv10-5_en_116_std.jpg")).toEqual({ tcgdexId: "sv10.5w", localId: "116" });
  });

  it("strips variant suffixes in the SVP promos folder", () => {
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_125-out.jpg")).toEqual({ tcgdexId: "svp", localId: "125" });
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_149_std-1.jpg")).toEqual({ tcgdexId: "svp", localId: "149" });
  });

  it("parses the SVP legacy promo shapes", () => {
    expect(parseSourceFile("scarlet-violet-promos", "en_US-Promo_SV-004-mimikyu_ex.jpg")).toEqual({ tcgdexId: "svp", localId: "004" });
    expect(parseSourceFile("scarlet-violet-promos", "en_US-Promo_SV-SV001-sprigatito.jpg")).toEqual({ tcgdexId: "svp", localId: "001" });
    expect(parseSourceFile("scarlet-violet-promos", "SVP_209_R_EN.png")).toEqual({ tcgdexId: "svp", localId: "209" });
  });

  it("returns null for legacy / non-modern files", () => {
    expect(parseSourceFile("base-set", "charizard-base-set-bs-4.jpg")).toBeNull();
    expect(parseSourceFile("sword-shield", "en_US-SWSH1-004-roserade.jpg")).toBeNull();
    expect(parseSourceFile("miscellaneous", "miscellaneous.ancient-mew-1.jpg")).toBeNull();
  });
});
