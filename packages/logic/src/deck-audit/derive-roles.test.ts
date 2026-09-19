import type { CardFunctionEntry, CardFunctionVerb } from "@pokedojo/types";

import { CARD_FUNCTION_VERBS } from "@pokedojo/types";
import { describe, expect, it } from "vitest";

import { deriveRoleMap, deriveRoles, VERB_TO_AXIS } from "./derive-roles.js";

const entry = (fn: CardFunctionVerb, strength: number): CardFunctionEntry => ({
  confidence: 0.9,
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
  it("maps verbs onto axes, taking the max strength per axis", () => {
    const roles = deriveRoles([entry("draw", 6), entry("tutor", 8), entry("gust", 5)]);
    expect(roles).toEqual([
      { axis: "draw-search", strength: 8 },
      { axis: "gust-targeting", strength: 5 },
    ]);
  });

  it("drops unmapped verbs", () => {
    expect(deriveRoles([entry("snipe", 9), entry("boost", 4)])).toEqual([]);
  });

  it("clamps strength to 1-10", () => {
    expect(deriveRoles([entry("accel", 0)])).toEqual([{ axis: "energy-accel", strength: 1 }]);
    expect(deriveRoles([entry("accel", 12)])).toEqual([{ axis: "energy-accel", strength: 10 }]);
  });
});

describe("deriveRoleMap", () => {
  it("maps every card and omits cards with no axis", () => {
    const map = deriveRoleMap(new Map([["A", [entry("heal", 3)]], ["B", [entry("prize", 3)]]]));
    expect([...map.keys()]).toEqual(["A"]);
    expect(map.get("A")).toEqual([{ axis: "recovery-tech", strength: 3 }]);
  });
});
