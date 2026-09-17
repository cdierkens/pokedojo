import { describe, expect, it } from "vitest";

import { cardDocIdFromLiveRef } from "./live-ref.js";

describe("cardDocIdFromLiveRef", () => {
  it("resolves a known Live code to a padded tcgdex doc id", () => {
    expect(cardDocIdFromLiveRef("TWM", "130")).toBe("sv06-130");
    expect(cardDocIdFromLiveRef("SSP", "76")).toBe("sv08-076");
  });

  it("returns null for an unknown Live code", () => {
    expect(cardDocIdFromLiveRef("ZZZ", "1")).toBeNull();
  });
});
