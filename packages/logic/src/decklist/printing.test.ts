import { describe, expect, it } from "vitest";

import { canonicalCollectorNumber, canonicalPrintingKey, derivePrintingIdentity } from "./printing.js";

describe("canonicalCollectorNumber", () => {
  it("strips leading zeros from numeric ids and keeps non-numeric ids verbatim", () => {
    expect(canonicalCollectorNumber("076")).toBe("76");
    expect(canonicalCollectorNumber("009")).toBe("9");
    expect(canonicalCollectorNumber("0")).toBe("0");
    expect(canonicalCollectorNumber("TG017")).toBe("TG017");
    expect(canonicalCollectorNumber("PR-SW")).toBe("PR-SW");
    expect(canonicalCollectorNumber("  058 ")).toBe("58");
  });
});

describe("canonicalPrintingKey", () => {
  it("matches padded and canonical forms of the same printing", () => {
    expect(canonicalPrintingKey({ collectorNumber: "058", setCode: "ssp" })).toBe(
      canonicalPrintingKey({ collectorNumber: "58", setCode: "SSP" }),
    );
    expect(canonicalPrintingKey({ collectorNumber: "TG017", setCode: "SVP" })).toBe("SVP:TG017");
  });
});

describe("derivePrintingIdentity", () => {
  it("derives an addable canonical ref with default and explicit sections", () => {
    expect(derivePrintingIdentity({ liveCode: "SSP", localId: "076", name: "Charizard ex" })).toEqual({
      addable: true,
      ref: { collectorNumber: "76", setCode: "SSP" },
    });
    expect(
      derivePrintingIdentity({ liveCode: "SSP", localId: "076", name: "Charizard ex", sectionType: "Pokémon" }).addable,
    ).toBe(true);
    expect(
      derivePrintingIdentity({ liveCode: "ASC", localId: "264", name: "Ultra Ball", sectionType: "Trainer" }).addable,
    ).toBe(true);
    expect(
      derivePrintingIdentity({ liveCode: "SVE", localId: "009", name: "Grass Energy", sectionType: "Energy" }),
    ).toEqual({ addable: true, ref: { collectorNumber: "9", setCode: "SVE" } });
  });

  it("keeps non-numeric TG ids addable and rejects no-digit ids", () => {
    expect(derivePrintingIdentity({ liveCode: "BRS", localId: "TG01", name: "Flareon" })).toEqual({
      addable: true,
      ref: { collectorNumber: "TG01", setCode: "BRS" },
    });
    expect(derivePrintingIdentity({ liveCode: "SWSHP", localId: "PR-SW", name: "Promo" })).toEqual({
      addable: false,
      reason: "unsupported-collector-number",
      ref: { collectorNumber: "PR-SW", setCode: "SWSHP" },
    });
  });

  it("reports missing live code and collector number", () => {
    expect(derivePrintingIdentity({ liveCode: null, localId: "076", name: "X" })).toEqual({
      addable: false,
      reason: "missing-live-code",
      ref: null,
    });
    expect(derivePrintingIdentity({ liveCode: "  ", localId: "076", name: "X" }).reason).toBe("missing-live-code");
    expect(derivePrintingIdentity({ liveCode: "SSP", localId: null, name: "X" })).toEqual({
      addable: false,
      reason: "missing-collector-number",
      ref: null,
    });
    expect(derivePrintingIdentity({ liveCode: "SSP", localId: "", name: "X" }).reason).toBe(
      "missing-collector-number",
    );
  });
});
