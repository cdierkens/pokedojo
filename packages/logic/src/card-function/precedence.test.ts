import { describe, expect, it } from "vitest";

import type { FacetSpec } from "./types.js";

import { excludeFacets, facetExclusionId, facetExclusionIds } from "./exclusions.js";
import { resolveFacets, shadowedKeys } from "./precedence.js";

describe("facetExclusionId", () => {
  it("names a value within its key", () => {
    expect(facetExclusionId("type", "water")).toBe("type:water");
    expect(facetExclusionId("functions", "lock:item")).toBe("functions:lock:item");
  });
});

describe("facetExclusionIds", () => {
  it("names every value of a set facet", () => {
    expect([...facetExclusionIds({ type: new Set(["fire", "water"]) }, "type")].sort()).toEqual([
      "type:fire",
      "type:water",
    ]);
  });

  it("names a range by its rendered bounds", () => {
    expect([...facetExclusionIds({ hp: { min: 300 } }, "hp")]).toEqual(["hp:300-"]);
  });

  it("names a boolean facet", () => {
    expect([...facetExclusionIds({ hasAbility: true }, "hasAbility")]).toEqual(["hasAbility:true"]);
  });

  it("is empty for a key the query did not assert", () => {
    expect([...facetExclusionIds({}, "type")]).toEqual([]);
  });

  it("revokes the whole key when applied", () => {
    const ids = facetExclusionIds({ type: new Set(["fire", "water"]) }, "type");
    expect(excludeFacets({ type: new Set(["fire", "water"]) }, new Set(ids))).toEqual({});
  });
});

describe("excludeFacets", () => {
  it("drops one value from a set", () => {
    const out = excludeFacets({ type: new Set(["fire", "water"]) }, new Set(["type:water"]));
    expect([...(out.type ?? [])]).toEqual(["fire"]);
  });

  it("omits the key when its last value is excluded", () => {
    const out = excludeFacets({ type: new Set(["water"]) }, new Set(["type:water"]));
    expect(out.type).toBeUndefined();
  });

  it("excludes a function selector by verb and target", () => {
    const facets: FacetSpec = { functions: new Set([{ function: "draw" }, { function: "lock", target: "item" }]) };
    const out = excludeFacets(facets, new Set(["functions:lock:item"]));
    expect([...(out.functions ?? [])]).toEqual([{ function: "draw" }]);
  });

  it("excludes a range by its rendered bounds", () => {
    const out = excludeFacets({ hp: { min: 300 } }, new Set(["hp:300-"]));
    expect(out.hp).toBeUndefined();
  });

  it("excludes a boolean facet", () => {
    expect(excludeFacets({ hasAbility: true }, new Set(["hasAbility:true"])).hasAbility).toBeUndefined();
  });

  it("ignores an exclusion that matches nothing", () => {
    const facets: FacetSpec = { type: new Set(["water"]) };
    expect(excludeFacets(facets, new Set(["type:fire"]))).toEqual(facets);
  });

  it("returns the spec untouched when nothing is excluded", () => {
    const facets: FacetSpec = { type: new Set(["water"]) };
    expect(excludeFacets(facets, new Set())).toEqual(facets);
  });

  it("does not mutate the input", () => {
    const facets: FacetSpec = { type: new Set(["fire", "water"]) };
    excludeFacets(facets, new Set(["type:water"]));
    expect([...(facets.type ?? [])].sort()).toEqual(["fire", "water"]);
  });
});

describe("resolveFacets", () => {
  it("returns the clicked spec when the text is silent", () => {
    const clicked: FacetSpec = { type: new Set(["fire"]) };
    expect(resolveFacets(clicked, {})).toEqual(clicked);
  });

  it("lets the text replace a clicked value for the same key", () => {
    const merged = resolveFacets({ type: new Set(["fire"]) }, { type: new Set(["water"]) });
    expect([...(merged.type ?? [])]).toEqual(["water"]);
  });

  it("keeps clicked keys the text says nothing about", () => {
    const merged = resolveFacets(
      { stage: new Set(["basic"]), type: new Set(["fire"]) },
      { type: new Set(["water"]) },
    );
    expect([...(merged.type ?? [])]).toEqual(["water"]);
    expect([...(merged.stage ?? [])]).toEqual(["basic"]);
  });

  it("takes the whole key rather than unioning it", () => {
    const merged = resolveFacets({ type: new Set(["fire", "grass"]) }, { type: new Set(["water"]) });
    expect([...(merged.type ?? [])]).toEqual(["water"]);
  });

  it("does not widen a clicked range when the text asserts the same key", () => {
    const merged = resolveFacets({ hp: { max: 300, min: 200 } }, { hp: { min: 60 } });
    expect(merged.hp).toEqual({ min: 60 });
  });

  it("keeps a clicked range the text is silent about", () => {
    const merged = resolveFacets({ hp: { max: 300, min: 200 } }, { type: new Set(["water"]) });
    expect(merged.hp).toEqual({ max: 300, min: 200 });
  });

  it("takes the text's boolean when both assert hasAbility", () => {
    expect(resolveFacets({ hasAbility: true }, { hasAbility: false }).hasAbility).toBe(false);
  });

  it("keeps function selectors the text is silent about", () => {
    const merged = resolveFacets(
      { functions: new Set([{ function: "heal" }]) },
      { type: new Set(["water"]) },
    );
    expect([...(merged.functions ?? [])]).toEqual([{ function: "heal" }]);
  });

  it("does not mutate either input", () => {
    const clicked: FacetSpec = { type: new Set(["fire"]) };
    const text: FacetSpec = { type: new Set(["water"]) };
    resolveFacets(clicked, text);
    expect([...(clicked.type ?? [])]).toEqual(["fire"]);
    expect([...(text.type ?? [])]).toEqual(["water"]);
  });

  it("treats an empty set as unasserted", () => {
    const merged = resolveFacets({ type: new Set(["fire"]) }, { type: new Set() });
    expect([...(merged.type ?? [])]).toEqual(["fire"]);
  });
});

describe("shadowedKeys", () => {
  it("lists keys where the text overrides a click", () => {
    expect(shadowedKeys({ hp: { min: 200 }, type: new Set(["fire"]) }, { type: new Set(["water"]) })).toEqual(["type"]);
  });

  it("is empty when the text agrees or is silent", () => {
    expect(shadowedKeys({ type: new Set(["water"]) }, { type: new Set(["water"]) })).toEqual([]);
    expect(shadowedKeys({ type: new Set(["fire"]) }, {})).toEqual([]);
  });
});
