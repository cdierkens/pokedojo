import { describe, expect, it } from "vitest";

import { facetsToParams, parseFacetParams, parseSearchParams } from "./facet-params";

describe("parseFacetParams", () => {
  it("returns an empty spec for no params", () => {
    expect(parseFacetParams(new URLSearchParams())).toEqual({});
  });

  it("parses set-valued facets from comma lists, normalizing energy names", () => {
    const spec = parseFacetParams(new URLSearchParams("type=Fire,electric&cat=pokemon&tt=item,supporter&et=basic&mech=ex&stage=stage1&weak=water&res=fighting&set=sv08&rarity=Double%20Rare"));
    expect([...(spec.type ?? [])]).toEqual(["fire", "lightning"]);
    expect([...(spec.category ?? [])]).toEqual(["pokemon"]);
    expect([...(spec.trainerType ?? [])]).toEqual(["item", "supporter"]);
    expect([...(spec.energyType ?? [])]).toEqual(["basic"]);
    expect([...(spec.mechanic ?? [])]).toEqual(["ex"]);
    expect([...(spec.stage ?? [])]).toEqual(["stage1"]);
    expect([...(spec.weakness ?? [])]).toEqual(["water"]);
    expect([...(spec.resistance ?? [])]).toEqual(["fighting"]);
    expect([...(spec.setId ?? [])]).toEqual(["sv08"]);
    expect([...(spec.rarity ?? [])]).toEqual(["Double Rare"]);
  });

  it("drops unknown enum values instead of failing", () => {
    const spec = parseFacetParams(new URLSearchParams("cat=pokemon,vehicle&type=ice&stage=mega"));
    expect([...(spec.category ?? [])]).toEqual(["pokemon"]);
    expect(spec.type).toBeUndefined();
    expect(spec.stage).toBeUndefined();
  });

  it("parses numeric ranges as min-max with open ends", () => {
    expect(parseFacetParams(new URLSearchParams("hp=120-")).hp).toEqual({ min: 120 });
    expect(parseFacetParams(new URLSearchParams("hp=-90")).hp).toEqual({ max: 90 });
    expect(parseFacetParams(new URLSearchParams("hp=60-120")).hp).toEqual({ max: 120, min: 60 });
    expect(parseFacetParams(new URLSearchParams("retreat=-1")).retreat).toEqual({ max: 1 });
    expect(parseFacetParams(new URLSearchParams("cost=2-3")).attackCostCount).toEqual({ max: 3, min: 2 });
    expect(parseFacetParams(new URLSearchParams("hp=abc")).hp).toBeUndefined();
  });

  it("parses hasAbility and function selectors", () => {
    const spec = parseFacetParams(new URLSearchParams("ability=1&fn=lock:item,draw,not-a-verb"));
    expect(spec.hasAbility).toBe(true);
    expect([...(spec.functions ?? [])]).toEqual([{ function: "lock", target: "item" }, { function: "draw" }]);
    expect(parseFacetParams(new URLSearchParams("ability=0")).hasAbility).toBe(false);
  });
});

describe("facetsToParams", () => {
  it("round-trips a spec through URLSearchParams", () => {
    const params = facetsToParams({
      attackCostCount: { max: 2 },
      category: new Set(["pokemon"]),
      functions: new Set([{ function: "draw" }, { function: "lock", target: "item" }]),
      hasAbility: true,
      hp: { min: 120 },
      type: new Set(["fire", "water"]),
    });
    expect(params.get("type")).toBe("fire,water");
    expect(params.get("fn")?.split(",").sort()).toEqual(["draw", "lock:item"]);
    expect(params.get("hp")).toBe("120-");
    expect(params.get("cost")).toBe("-2");
    expect(params.get("ability")).toBe("1");
    expect(parseFacetParams(params)).toEqual({
      attackCostCount: { max: 2 },
      category: new Set(["pokemon"]),
      functions: new Set([{ function: "draw" }, { function: "lock", target: "item" }]),
      hasAbility: true,
      hp: { min: 120 },
      type: new Set(["fire", "water"]),
    });
  });

  it("emits nothing for an empty spec", () => {
    expect(facetsToParams({}).toString()).toBe("");
  });
});

describe("parseSearchParams", () => {
  it("reads q, format, materialized flag and facets", () => {
    const state = parseSearchParams(new URLSearchParams("q=heal&format=standard&m=1&type=fire&t=structured&v=card%20draw"));
    expect(state).toEqual({
      exclusions: new Set(),
      facets: { type: new Set(["fire"]) },
      format: "standard",
      freeTextForVector: "card draw",
      materialized: true,
      q: "heal",
      textFacets: {},
      tilt: "structured",
    });
  });

  it("separates clicked facets from the ones the query asserted", () => {
    const state = parseSearchParams(new URLSearchParams("q=water+mon&type=fire&ptype=water&pcat=pokemon&pfn=draw&php=300-"));
    expect([...(state.facets.type ?? [])]).toEqual(["fire"]);
    expect([...(state.textFacets.type ?? [])]).toEqual(["water"]);
    expect([...(state.textFacets.category ?? [])]).toEqual(["pokemon"]);
    expect([...(state.textFacets.functions ?? [])]).toEqual([{ function: "draw" }]);
    expect(state.textFacets.hp).toEqual({ min: 300 });
  });

  it("reads revoked query facets from x", () => {
    const state = parseSearchParams(new URLSearchParams("q=water+mon&ptype=water&x=type%3Awater%2Cfn%3Adraw"));
    expect([...state.exclusions].sort()).toEqual(["fn:draw", "type:water"]);
  });

  it("has no exclusions when x is absent or empty", () => {
    expect(parseSearchParams(new URLSearchParams("q=x")).exclusions.size).toBe(0);
    expect(parseSearchParams(new URLSearchParams("q=x&x=")).exclusions.size).toBe(0);
  });

  it("keeps the two namespaces independent when only one is present", () => {
    expect(parseSearchParams(new URLSearchParams("q=x&ptype=water")).facets).toEqual({});
    expect(parseSearchParams(new URLSearchParams("q=x&type=fire")).textFacets).toEqual({});
  });

  it("defaults format to standard and rejects unknown formats", () => {
    expect(parseSearchParams(new URLSearchParams("q=x")).format).toBe("standard");
    expect(parseSearchParams(new URLSearchParams("q=x&format=vintage")).format).toBe("standard");
    expect(parseSearchParams(new URLSearchParams("q=x&format=expanded")).format).toBe("expanded");
  });

  it("defaults invalid tilt to none", () => {
    expect(parseSearchParams(new URLSearchParams("q=x&t=sideways")).tilt).toBe("none");
    expect(parseSearchParams(new URLSearchParams("q=x")).tilt).toBe("none");
  });
});
