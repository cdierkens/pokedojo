import { describe, expect, it } from "vitest";

import type { FacetSpec } from "./types.js";

import { isFacetAsserted, resolveFacets, shadowedKeys } from "./precedence.js";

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

  it("lets the text replace a clicked regulationMark and keeps silent clicked marks", () => {
    expect([...(resolveFacets({ regulationMark: new Set(["h"]) }, { regulationMark: new Set(["i"]) }).regulationMark ?? [])]).toEqual(["i"]);
    expect([...(resolveFacets({ regulationMark: new Set(["h"]) }, { type: new Set(["water"]) }).regulationMark ?? [])]).toEqual(["h"]);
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

  it("reports a regulationMark conflict", () => {
    expect(shadowedKeys({ regulationMark: new Set(["h"]) }, { regulationMark: new Set(["i"]) })).toEqual(["regulationMark"]);
  });
});

describe("isFacetAsserted", () => {
  it("treats undefined and an empty set as unasserted", () => {
    expect(isFacetAsserted(undefined)).toBe(false);
    expect(isFacetAsserted(new Set<"fire">())).toBe(false);
    expect(isFacetAsserted(new Set<"fire">(["fire"]))).toBe(true);
    expect(isFacetAsserted(false)).toBe(true);
  });
});
