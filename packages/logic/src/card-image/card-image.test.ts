import { describe, expect, it } from "vitest";

import { isSelfHostedSetId, parseSourceFile } from "./on-disk.js";
import { parseTcgdexCardId } from "./tcgdex.js";
import { CARD_IMAGE_CDN_BASE, cardImageUrl } from "./url.js";

describe("CARD_IMAGE_CDN_BASE", () => {
  it("points at the self-hosted CDN", () => {
    expect(CARD_IMAGE_CDN_BASE).toBe("https://storage.googleapis.com/pokemon-496719-card-images");
  });
});

describe("cardImageUrl", () => {
  it("builds {base}/{setId}/{paddedLocalId}.jpg", () => {
    expect(cardImageUrl("sv08", "76")).toBe("https://storage.googleapis.com/pokemon-496719-card-images/sv08/076.jpg");
    expect(cardImageUrl("sv06", "92")).toBe("https://storage.googleapis.com/pokemon-496719-card-images/sv06/092.jpg");
    expect(cardImageUrl("me01", "114")).toBe("https://storage.googleapis.com/pokemon-496719-card-images/me01/114.jpg");
  });

  it("pads to width 3 by default", () => {
    expect(cardImageUrl("sv10", "189")).toBe("https://storage.googleapis.com/pokemon-496719-card-images/sv10/189.jpg");
    expect(cardImageUrl("sv03.5", "62")).toBe("https://storage.googleapis.com/pokemon-496719-card-images/sv03.5/062.jpg");
  });

  it("keeps non-numeric localIds verbatim", () => {
    expect(cardImageUrl("svp", "SV001")).toBe("https://storage.googleapis.com/pokemon-496719-card-images/svp/SV001.jpg");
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

  it("parses dotted special-set ids", () => {
    expect(parseTcgdexCardId("sv04.5-091")).toEqual({ localId: "091", setId: "sv04.5" });
    expect(parseTcgdexCardId("me02.5-158")).toEqual({ localId: "158", setId: "me02.5" });
    expect(parseTcgdexCardId("sv8.5-035")).toEqual({ localId: "035", setId: "sv08.5" });
    expect(parseTcgdexCardId("swsh3.5-62")).toEqual({ localId: "62", setId: "swsh3.5" });
  });

  it("parses sv10.5 split sets (Black Bolt / White Flare)", () => {
    expect(parseTcgdexCardId("sv10.5b-071")).toEqual({ localId: "071", setId: "sv10.5b" });
    expect(parseTcgdexCardId("sv10.5w-116")).toEqual({ localId: "116", setId: "sv10.5w" });
  });

  it("lowercases the set id", () => {
    expect(parseTcgdexCardId("SV6-092")).toEqual({ localId: "092", setId: "sv06" });
  });

  it("returns null for malformed ids", () => {
    expect(parseTcgdexCardId("not-an-id")).toBeNull();
    expect(parseTcgdexCardId("sv6")).toBeNull();
  });
});

describe("isSelfHostedSetId", () => {
  it("is true for the 26 modern (sv + me) set ids", () => {
    expect(isSelfHostedSetId("sv01")).toBe(true);
    expect(isSelfHostedSetId("sv08")).toBe(true);
    expect(isSelfHostedSetId("sv03.5")).toBe(true);
    expect(isSelfHostedSetId("sv10.5b")).toBe(true);
    expect(isSelfHostedSetId("me02.5")).toBe(true);
    expect(isSelfHostedSetId("mep")).toBe(true);
    expect(isSelfHostedSetId("sve")).toBe(true);
  });

  it("is false for legacy and unknown set ids", () => {
    expect(isSelfHostedSetId("swsh12")).toBe(false);
    expect(isSelfHostedSetId("base1")).toBe(false);
    expect(isSelfHostedSetId("sm12")).toBe(false);
    expect(isSelfHostedSetId("nope")).toBe(false);
  });
});

describe("parseSourceFile (modern _en_ folders)", () => {
  it("parses main sv/me files, stripping _std and -N noise", () => {
    expect(parseSourceFile("surging-sparks", "sv8_en_149_std.jpg")).toEqual({ localId: "149", tcgdexId: "sv08" });
    expect(parseSourceFile("scarlet-violet", "sv1_en_068-1.jpg")).toEqual({ localId: "068", tcgdexId: "sv01" });
    expect(parseSourceFile("151", "sv3-5_en_062_std.jpg")).toEqual({ localId: "062", tcgdexId: "sv03.5" });
    expect(parseSourceFile("mega-evolution", "me1_en_105_std.jpg")).toEqual({ localId: "105", tcgdexId: "me01" });
    expect(parseSourceFile("ascended-heroes", "me2-5_en_264_std.jpg")).toEqual({ localId: "264", tcgdexId: "me02.5" });
  });

  it("handles the four override folders", () => {
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_063_std.jpg")).toEqual({ localId: "063", tcgdexId: "svp" });
    expect(parseSourceFile("mega-evolution-promos", "mebsp_en_003_std.jpg")).toEqual({ localId: "003", tcgdexId: "mep" });
    expect(parseSourceFile("black-bolt", "zsv10-5_en_071_std.jpg")).toEqual({ localId: "071", tcgdexId: "sv10.5b" });
    expect(parseSourceFile("white-flare", "rsv10-5_en_116_std.jpg")).toEqual({ localId: "116", tcgdexId: "sv10.5w" });
  });

  it("strips variant suffixes in the SVP promos folder", () => {
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_125-out.jpg")).toEqual({ localId: "125", tcgdexId: "svp" });
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_149_std-1.jpg")).toEqual({ localId: "149", tcgdexId: "svp" });
  });

  it("parses the SVP legacy promo shapes", () => {
    expect(parseSourceFile("scarlet-violet-promos", "en_US-Promo_SV-004-mimikyu_ex.jpg")).toEqual({ localId: "004", tcgdexId: "svp" });
    expect(parseSourceFile("scarlet-violet-promos", "en_US-Promo_SV-SV001-sprigatito.jpg")).toEqual({ localId: "001", tcgdexId: "svp" });
    expect(parseSourceFile("scarlet-violet-promos", "SVP_209_R_EN.png")).toEqual({ localId: "209", tcgdexId: "svp" });
  });

  it("returns null for legacy / non-modern files", () => {
    expect(parseSourceFile("base-set", "charizard-base-set-bs-4.jpg")).toBeNull();
    expect(parseSourceFile("sword-shield", "en_US-SWSH1-004-roserade.jpg")).toBeNull();
    expect(parseSourceFile("miscellaneous", "miscellaneous.ancient-mew-1.jpg")).toBeNull();
  });
});
