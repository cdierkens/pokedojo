import { describe, expect, it } from "vitest";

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
