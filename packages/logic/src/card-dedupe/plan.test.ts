import { describe, expect, it } from "vitest";

import { padLocalId } from "../card-identity/index.js";
import { type CardDocIdContext, decideDedupeAction, planCardDocId } from "./plan.js";

const CTX: CardDocIdContext = {
  liveCodes: new Set(["ASC", "MEP", "SSP", "SVP"]),
  paddingWidthByLiveCode: new Map([
    ["ASC", 3],
    ["MEP", 3],
    ["SSP", 3],
    ["SVP", 3],
  ]),
  tcgdexToLiveCode: new Map([
    ["me02.5", "ASC"],
    ["mep", "MEP"],
    ["sv08", "SSP"],
    ["svp", "SVP"],
  ]),
};

describe("padLocalId", () => {
  it("pads numeric localIds to the padding width", () => {
    expect(padLocalId("66", 3)).toBe("066");
    expect(padLocalId("1", 3)).toBe("001");
  });

  it("leaves non-numeric localIds untouched", () => {
    expect(padLocalId("1a", 3)).toBe("1a");
    expect(padLocalId("TG01", 3)).toBe("TG01");
  });
});

describe("planCardDocId", () => {
  it("keeps a canonical docId", () => {
    expect(planCardDocId("MEP-066", CTX)).toEqual({ kind: "keep" });
  });

  it("flags a short-padded localId as mis-keyed", () => {
    expect(planCardDocId("MEP-66", CTX)).toEqual({
      canonical: "MEP-066",
      kind: "mis-keyed",
      liveCode: "MEP",
      localId: "66",
    });
  });

  it("resolves a tcgdexId key to its liveCode", () => {
    expect(planCardDocId("sv08-001", CTX)).toEqual({
      canonical: "SSP-001",
      kind: "mis-keyed",
      liveCode: "SSP",
      localId: "001",
    });
  });

  it("resolves a tcgdexId key with a short localId", () => {
    expect(planCardDocId("me02.5-1", CTX)).toEqual({
      canonical: "ASC-001",
      kind: "mis-keyed",
      liveCode: "ASC",
      localId: "1",
    });
  });

  it("returns unknown-key for an unrecognized key", () => {
    expect(planCardDocId("XYZ-001", CTX)).toEqual({ key: "XYZ", kind: "unknown-key" });
  });

  it("returns unknown-key for a docId without a dash", () => {
    expect(planCardDocId("MEP", CTX)).toEqual({ key: "MEP", kind: "unknown-key" });
  });
});

describe("decideDedupeAction", () => {
  it("deletes when the canonical doc exists with the same name", () => {
    expect(decideDedupeAction("Tyrantrum", true, "Tyrantrum")).toEqual({ kind: "delete" });
  });

  it("rewrites when the canonical doc does not exist", () => {
    expect(decideDedupeAction("Tyrantrum", false, undefined)).toEqual({ kind: "rewrite" });
  });

  it("reports a conflict when names differ", () => {
    expect(decideDedupeAction("Tyrantrum", true, "Excadrill")).toEqual({ kind: "conflict" });
  });
});
