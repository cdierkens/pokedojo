import type { CardFunctionEntry, CardFunctionVerb } from "@pokedojo/types";

import { CARD_FUNCTION_VERBS, LOW_CONFIDENCE_THRESHOLD } from "@pokedojo/types";
import { describe, expect, it } from "vitest";

import { deriveRoleMap, deriveRoles, VERB_TO_AXIS } from "./derive-roles.js";

const entry = (fn: CardFunctionVerb, strength: number, confidence = 0.9): CardFunctionEntry => ({
  confidence,
  function: fn,
  primary: true,
  scope: null,
  source: "item",
  strength,
  target: null,
});

describe("VERB_TO_AXIS", () => {
  it("only maps known verbs", () => {
    for (const verb of Object.keys(VERB_TO_AXIS)) expect(CARD_FUNCTION_VERBS).toContain(verb);
  });
});

describe("deriveRoles", () => {
  it("maps verbs onto axes, scaling 0-1 function strength to 1-10 and taking the max per axis", () => {
    const roles = deriveRoles([entry("draw", 0.6), entry("tutor", 0.8), entry("gust", 0.5)]);
    expect(roles).toEqual([
      { axis: "draw-search", strength: 8 },
      { axis: "gust-targeting", strength: 5 },
    ]);
  });

  it("ignores entries below the confidence threshold (default LOW_CONFIDENCE_THRESHOLD)", () => {
    expect(deriveRoles([entry("draw", 0.9, 0.5)])).toEqual([]);
    expect(deriveRoles([entry("draw", 0.9, LOW_CONFIDENCE_THRESHOLD)])).toEqual([{ axis: "draw-search", strength: 9 }]);
    expect(deriveRoles([entry("draw", 0.9, 0.5)], { minConfidence: 0.4 })).toEqual([{ axis: "draw-search", strength: 9 }]);
  });

  it("drops unmapped verbs", () => {
    expect(deriveRoles([entry("snipe", 0.9), entry("boost", 0.4)])).toEqual([]);
  });

  it("clamps strength to 1-10", () => {
    expect(deriveRoles([entry("accel", 0)])).toEqual([{ axis: "energy-accel", strength: 1 }]);
    expect(deriveRoles([entry("accel", 1.2)])).toEqual([{ axis: "energy-accel", strength: 10 }]);
  });
});

describe("deriveRoleMap", () => {
  it("keeps every classified card, with an empty role list when no verb maps to an axis", () => {
    const map = deriveRoleMap(new Map([["A", [entry("heal", 0.3)]], ["B", [entry("prize", 0.3)]]]));
    expect([...map.keys()]).toEqual(["A", "B"]);
    expect(map.get("A")).toEqual([{ axis: "recovery-tech", strength: 3 }]);
    expect(map.get("B")).toEqual([]);
  });
});
