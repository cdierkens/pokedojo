import { describe, expect, it } from "vitest";

import { cardDocId, refKeyFromDocId } from "./doc-id.js";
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
  it("builds {liveCode}-{paddedLocalId}", () => {
    expect(cardDocId("SSP", "76", 3)).toBe("SSP-076");
    expect(cardDocId("MEW", "4", 3)).toBe("MEW-004");
  });

  it("keeps non-numeric localIds verbatim", () => {
    expect(cardDocId("SVP", "TG017", 3)).toBe("SVP-TG017");
  });
});

describe("refKeyFromDocId", () => {
  it("recovers the unpadded ref key from a padded docId", () => {
    expect(refKeyFromDocId("SSP-076")).toBe("SSP-76");
    expect(refKeyFromDocId("MEW-004")).toBe("MEW-4");
    expect(refKeyFromDocId("ASC-016")).toBe("ASC-16");
  });

  it("keeps non-numeric collector numbers verbatim", () => {
    expect(refKeyFromDocId("SVP-TG017")).toBe("SVP-TG017");
    expect(refKeyFromDocId("SVP-PR-SW")).toBe("SVP-PR-SW");
  });

  it("handles per-set padding widths other than 3", () => {
    expect(refKeyFromDocId("TK4G-09")).toBe("TK4G-9");
    expect(refKeyFromDocId("B2-07")).toBe("B2-7");
  });

  it("returns null when the docId has no separator", () => {
    expect(refKeyFromDocId("nohyphen")).toBeNull();
    expect(refKeyFromDocId("")).toBeNull();
  });
});
