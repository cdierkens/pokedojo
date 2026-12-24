import type { FacetSpec } from "@pokedojo/logic";

import { describe, expect, it } from "vitest";

import { countActiveFacets, facetChips, removeFacetChip } from "./facet-chips";

describe("facetChips", () => {
  it("renders one chip per set value, range, boolean and function selector", () => {
    const spec: FacetSpec = {
      functions: new Set([{ function: "draw" }, { function: "lock", target: "item" }]),
      hasAbility: true,
      hp: { min: 120 },
      type: new Set(["fire", "water"]),
    };

    const labels = facetChips(spec).map((c) => c.label).sort();

    expect(labels).toEqual(
      ["Ability", "Draw", "Fire", "HP ≥ 120", "Lock → item", "Water"].sort(),
    );
  });

  it("renders regulation mark chips and removes them", () => {
    const spec: FacetSpec = { regulationMark: new Set(["h", "none"]) };
    const chips = facetChips(spec);
    expect(chips.map((c) => c.label).sort()).toEqual(["No mark", "Regulation H"]);
    const [hChip] = chips.filter((c) => c.label === "Regulation H");
    expect([...(removeFacetChip(spec, hChip!).regulationMark ?? [])]).toEqual(["none"]);
  });

  it("formats bounded and max-only ranges", () => {
    expect(facetChips({ hp: { max: 90, min: 60 } })[0]?.label).toBe("HP 60–90");
    expect(facetChips({ retreat: { max: 1 } })[0]?.label).toBe("Retreat ≤ 1");
    expect(facetChips({ hasAbility: false })[0]?.label).toBe("No ability");
  });
});

describe("removeFacetChip", () => {
  it("removes a single set value and drops the key when empty", () => {
    const spec: FacetSpec = { stage: new Set(["basic"]), type: new Set(["fire", "water"]) };
    const [chip] = facetChips(spec).filter((c) => c.label === "Fire");
    const next = removeFacetChip(spec, chip!);
    expect([...(next.type ?? [])]).toEqual(["water"]);

    const [stageChip] = facetChips(next).filter((c) => c.label === "Basic");
    expect(removeFacetChip(next, stageChip!)).toEqual({ type: new Set(["water"]) });
  });

  it("removes ranges, booleans and one function selector", () => {
    const spec: FacetSpec = {
      functions: new Set([{ function: "draw" }, { function: "lock", target: "item" }]),
      hasAbility: true,
      hp: { min: 120 },
    };
    const chips = facetChips(spec);
    const after = chips.reduce((acc, chip) => (chip.label === "Draw" ? acc : removeFacetChip(acc, chip)), spec);
    expect(after).toEqual({ functions: new Set([{ function: "draw" }]) });
  });
});

describe("countActiveFacets", () => {
  it("counts chips", () => {
    expect(countActiveFacets({})).toBe(0);
    expect(countActiveFacets({ hp: { min: 1 }, type: new Set(["fire", "water"]) })).toBe(3);
  });
});
