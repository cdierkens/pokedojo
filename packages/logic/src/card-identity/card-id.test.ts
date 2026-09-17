import { describe, expect, it } from "vitest";

import { cardDocId, splitCardDocId } from "./doc-id.js";
import { DEFAULT_PADDING_WIDTH, padLocalId } from "./pad.js";

describe("padLocalId", () => {
  it("zero-pads numeric localIds to the padding width", () => {
    expect(padLocalId("66", 3)).toBe("066");
    expect(padLocalId("4", 3)).toBe("004");
    expect(padLocalId("123", 3)).toBe("123");
  });

  it("leaves already-padded ids unchanged", () => {
    expect(padLocalId("066", 3)).toBe("066");
  });

  it("leaves non-numeric localIds verbatim (promos, trainer gallery)", () => {
    expect(padLocalId("TG017", 3)).toBe("TG017");
    expect(padLocalId("SWSH014", 3)).toBe("SWSH014");
    expect(padLocalId("SV001", 3)).toBe("SV001");
    expect(padLocalId("PR-SW", 3)).toBe("PR-SW");
  });

  it("honors per-set widths other than 3", () => {
    expect(padLocalId("9", 2)).toBe("09");
    expect(padLocalId("9", 1)).toBe("9");
  });
});

describe("DEFAULT_PADDING_WIDTH", () => {
  it("is 3", () => {
    expect(DEFAULT_PADDING_WIDTH).toBe(3);
  });
});

describe("cardDocId", () => {
  it("builds {tcgdexSetId}-{localId} without padding", () => {
    expect(cardDocId("sv08", "076")).toBe("sv08-076");
    expect(cardDocId("30th-c", "001")).toBe("30th-c-001");
    expect(cardDocId("me02.5", "1")).toBe("me02.5-1");
  });

  it("keeps non-numeric localIds verbatim", () => {
    expect(cardDocId("svp", "TG017")).toBe("svp-TG017");
    expect(cardDocId("swshp", "PR-SW")).toBe("swshp-PR-SW");
  });
});

describe("splitCardDocId", () => {
  it("splits on the last dash so tcgdex set ids may contain dashes", () => {
    expect(splitCardDocId("sv08-076")).toEqual({ localId: "076", tcgdexSetId: "sv08" });
    expect(splitCardDocId("30th-c-001")).toEqual({ localId: "001", tcgdexSetId: "30th-c" });
    expect(splitCardDocId("swshp-PR-SW")).toEqual({ localId: "SW", tcgdexSetId: "swshp-PR" });
  });

  it("preserves dots in set ids", () => {
    expect(splitCardDocId("me02.5-274")).toEqual({ localId: "274", tcgdexSetId: "me02.5" });
  });

  it("returns null when either side of the separator is missing", () => {
    expect(splitCardDocId("nohyphen")).toBeNull();
    expect(splitCardDocId("-001")).toBeNull();
    expect(splitCardDocId("sv08-")).toBeNull();
    expect(splitCardDocId("")).toBeNull();
  });
});
