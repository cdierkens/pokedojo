import { describe, expect, it } from "vitest";

import { planSetRetirement } from "./retirement.js";

const SIT_OLD = {
  docId: "swsh12.5tg",
  liveCode: "SIT:TG",
  name: "Silver Tempest Trainer Gallery",
  tcgdexId: "swsh12.5tg",
};
const SSP = { docId: "sv08", liveCode: "SSP", name: "Surging Sparks", tcgdexId: "sv08" };

describe("planSetRetirement", () => {
  it("retires a local set whose id left upstream and names its same-name successor", () => {
    const plan = planSetRetirement([SSP, SIT_OLD], [{ id: "sv08", name: "Surging Sparks" }, { id: "swsh12tg", name: "Silver Tempest Trainer Gallery" }]);

    expect(plan.retired).toEqual([
      {
        docId: "swsh12.5tg",
        liveCode: "SIT:TG",
        name: "Silver Tempest Trainer Gallery",
        setId: "swsh12.5tg",
        successorId: "swsh12tg",
      },
    ]);
    expect(plan.unverified).toEqual([]);
  });

  it("keeps sets that are still served upstream", () => {
    const plan = planSetRetirement([SSP], [{ id: "sv08", name: "Surging Sparks" }]);

    expect(plan).toEqual({ retired: [], unverified: [] });
  });

  it("puts a retirement with no same-name successor in unverified", () => {
    const plan = planSetRetirement(
      [{ docId: "gone1", liveCode: "XYZ", name: "Removed Set", tcgdexId: "gone1" }],
      [{ id: "sv08", name: "Surging Sparks" }],
    );

    expect(plan.retired.map((set) => set.setId)).toEqual(["gone1"]);
    expect(plan.unverified.map((set) => set.setId)).toEqual(["gone1"]);
    expect(plan.retired[0]?.successorId).toBeNull();
  });

  it("treats an ambiguous same-name match as unverified", () => {
    const plan = planSetRetirement(
      [{ docId: "old", liveCode: "ABC", name: "Same Name", tcgdexId: "old" }],
      [{ id: "new1", name: "Same Name" }, { id: "new2", name: "Same Name" }],
    );

    expect(plan.unverified.map((set) => set.setId)).toEqual(["old"]);
  });

  it("matches successors ignoring case and surrounding whitespace", () => {
    const plan = planSetRetirement(
      [{ docId: "old", liveCode: "ABC", name: "Silver Tempest Trainer Gallery", tcgdexId: "old" }],
      [{ id: "new", name: "  silver tempest trainer gallery " }],
    );

    expect(plan.retired[0]?.successorId).toBe("new");
  });

  it("compares against the tcgdex id, not the Firestore doc id", () => {
    const plan = planSetRetirement(
      [{ docId: "live-code-alias", liveCode: "SIT:TG", name: "Silver Tempest Trainer Gallery", tcgdexId: "swsh12tg" }],
      [{ id: "swsh12tg", name: "Silver Tempest Trainer Gallery" }],
    );

    expect(plan.retired).toEqual([]);
  });

  it("sorts retirements by set id", () => {
    const plan = planSetRetirement(
      [
        { docId: "b", liveCode: "B", name: "B Set", tcgdexId: "b" },
        { docId: "a", liveCode: "A", name: "A Set", tcgdexId: "a" },
      ],
      [],
    );

    expect(plan.retired.map((set) => set.setId)).toEqual(["a", "b"]);
  });
});
