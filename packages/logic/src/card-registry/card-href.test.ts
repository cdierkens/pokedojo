import { describe, expect, it } from "vitest";

import { cardHref } from "./card-href.js";

describe("cardHref", () => {
  it("uses the Live ref when the set is Live-addressable", () => {
    expect(cardHref({ docId: "sv08-076", ref: { collectorNumber: "76", setCode: "SSP" }, tcgdexSetId: "sv08" }))
      .toBe("/cards/SSP/76");
  });

  it("falls back to the tcgdex doc-id path for companion sets sharing a Live code", () => {
    expect(cardHref({ docId: "30th-c-001", ref: { collectorNumber: "1", setCode: "30C" }, tcgdexSetId: "30th-c" }))
      .toBe("/cards/30th-c/001");
  });

  it("falls back to the doc-id path when the Live code is unknown to the catalog", () => {
    expect(cardHref({ docId: "zz99-005", ref: { collectorNumber: "5", setCode: "ZZZ" }, tcgdexSetId: "zz99" }))
      .toBe("/cards/zz99/005");
  });

  it("uses the Live ref when docId is missing (legacy callers)", () => {
    expect(cardHref({ ref: { collectorNumber: "76", setCode: "SSP" } })).toBe("/cards/SSP/76");
  });
});
