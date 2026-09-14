import { describe, expect, it } from "vitest";

import { isSelfHostedSetId } from "./self-hosted.js";
import { parseTcgdexCardId } from "./tcgdex.js";
import { CARD_IMAGE_CDN_BASE, cardImageUrl } from "./url.js";

describe("CARD_IMAGE_CDN_BASE", () => {
  it("points at the self-hosted CDN", () => {
    expect(CARD_IMAGE_CDN_BASE).toBe("https://storage.googleapis.com/cdn.pokedojo.pro");
  });
});

describe("cardImageUrl", () => {
  it("builds {base}/{setId}/{paddedLocalId}.jpg", () => {
    expect(cardImageUrl("sv08", "76")).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/sv08/076.jpg");
    expect(cardImageUrl("sv06", "92")).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/sv06/092.jpg");
    expect(cardImageUrl("me01", "114")).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/me01/114.jpg");
  });

  it("pads to width 3 by default", () => {
    expect(cardImageUrl("sv10", "189")).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/sv10/189.jpg");
    expect(cardImageUrl("sv03.5", "62")).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/sv03.5/062.jpg");
  });

  it("keeps non-numeric localIds verbatim", () => {
    expect(cardImageUrl("svp", "SV001")).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/svp/SV001.jpg");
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
