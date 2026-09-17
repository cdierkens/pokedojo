/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mocks require type assertions */
import { describe, expect, it } from "vitest";

import { resolveSetDocForLiveCode } from "./live-code.js";

function snap(id: string, data: Record<string, unknown>): FirebaseFirestore.QueryDocumentSnapshot {
  return { data: () => data, id } as unknown as FirebaseFirestore.QueryDocumentSnapshot;
}

describe("resolveSetDocForLiveCode", () => {
  it("treats an old live-code-keyed doc and its tcgdex-keyed twin as one set, preferring the twin", () => {
    const old = snap("SSP", { liveCode: "SSP", tcgdexId: "sv08" });
    const twin = snap("sv08", { liveCode: "SSP", tcgdexId: "sv08" });
    const result = resolveSetDocForLiveCode([old, twin]);
    expect(result._tag).toBe("resolved");
    if (result._tag === "resolved") expect(result.doc.id).toBe("sv08");
  });

  it("falls back to the old doc when no twin exists yet", () => {
    const result = resolveSetDocForLiveCode([snap("SSP", { liveCode: "SSP", tcgdexId: "sv08" })]);
    expect(result._tag).toBe("resolved");
    if (result._tag === "resolved") expect(result.doc.id).toBe("SSP");
  });

  it("ignores docs with a blank tcgdexId", () => {
    const result = resolveSetDocForLiveCode([
      snap("junk", { liveCode: "SSP", tcgdexId: "" }),
      snap("sv08", { liveCode: "SSP", tcgdexId: "sv08" }),
    ]);
    expect(result._tag).toBe("resolved");
    if (result._tag === "resolved") expect(result.doc.id).toBe("sv08");
  });

  it("is ambiguous for unrelated sets", () => {
    expect(resolveSetDocForLiveCode([
      snap("sv08", { tcgdexId: "sv08" }),
      snap("sv09", { tcgdexId: "sv09" }),
    ])).toEqual({ _tag: "ambiguous", tcgdexIds: ["sv08", "sv09"] });
  });
});
