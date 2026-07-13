import { describe, expect, it } from "vitest";

import { highlightVerb } from "./newsletter-verb.js";

describe("highlightVerb", () => {
  it("returns Watch for YouTube", () => {
    expect(highlightVerb("YouTube")).toBe("Watch");
    expect(highlightVerb("TrickyGym (YouTube)")).toBe("Watch");
  });

  it("returns Discuss for reddit/twitter labels", () => {
    expect(highlightVerb("r/pkmntcg")).toBe("Discuss");
    expect(highlightVerb("Reddit")).toBe("Discuss");
    expect(highlightVerb("Twitter")).toBe("Discuss");
  });

  it("returns Read for everything else", () => {
    expect(highlightVerb("PokéBeach")).toBe("Read");
    expect(highlightVerb("Pokémon.com")).toBe("Read");
    expect(highlightVerb("Limitless TCG")).toBe("Read");
    expect(highlightVerb("TCGPlayer")).toBe("Read");
    expect(highlightVerb("PokémonCard.io")).toBe("Read");
    expect(highlightVerb("Unknown source")).toBe("Read");
  });
});
