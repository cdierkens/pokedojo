import { describe, expect, it } from "vitest";

import { cardDocId } from "./doc-id.js";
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
