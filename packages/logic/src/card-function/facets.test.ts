import type { CardFunctionEntry } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import type { FacetCardInput } from "./facets.js";

import { hasAnyFacet, matchesFacets } from "./facets.js";

const HEAL: CardFunctionEntry = {
  confidence: 0.9, function: "heal", primary: true, scope: null, source: "attack", strength: 0.8, target: "damage",
};
const LOCK_ITEM: CardFunctionEntry = { ...HEAL, function: "lock", primary: false, source: "ability", target: "item" };
const LOCK_ANY: CardFunctionEntry = { ...LOCK_ITEM, target: null };

const POKEMON: FacetCardInput = {
  abilities: [{ name: "Shield" }],
  attacks: [{ cost: ["Water", "Colorless"] }, { cost: ["Water"] }],
  category: "Pokemon",
  energyType: null,
  entries: [HEAL, LOCK_ITEM],
  hp: 120,
  name: "Shield Pokémon",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: [{ type: "Fighting" }],
  retreat: 2,
  setId: "sv08",
  stage: "Stage1",
  suffix: "EX",
  trainerType: null,
  types: ["Water"],
  weaknesses: [{ type: "Lightning" }],
};

const SUPPORTER: FacetCardInput = {
  ...POKEMON,
  abilities: null, attacks: null, category: "Trainer", entries: [], hp: null, resistances: null,
  retreat: null, stage: null, suffix: null, trainerType: "Supporter", types: null, weaknesses: null,
};

const SPECIAL_ENERGY: FacetCardInput = {
  ...SUPPORTER, category: "Energy", energyType: "Special", trainerType: null,
};

describe("matchesFacets", () => {
  it("matches everything on an empty spec", () => {
    expect(matchesFacets(POKEMON, {})).toBe(true);
    expect(matchesFacets(SUPPORTER, {})).toBe(true);
  });

  it("compares category, stage and trainerType case-insensitively", () => {
    expect(matchesFacets(POKEMON, { category: new Set(["pokemon"]) })).toBe(true);
    expect(matchesFacets(SUPPORTER, { category: new Set(["pokemon"]) })).toBe(false);
    expect(matchesFacets(POKEMON, { stage: new Set(["stage1"]) })).toBe(true);
    expect(matchesFacets(POKEMON, { stage: new Set(["basic"]) })).toBe(false);
    expect(matchesFacets(SUPPORTER, { trainerType: new Set(["supporter"]) })).toBe(true);
    expect(matchesFacets(SUPPORTER, { trainerType: new Set(["item"]) })).toBe(false);
  });

  it("ORs values within a facet and ANDs across facets", () => {
    expect(matchesFacets(POKEMON, { category: new Set(["pokemon", "trainer"]) })).toBe(true);
    expect(matchesFacets(POKEMON, { category: new Set(["pokemon"]), stage: new Set(["basic"]) })).toBe(false);
  });

  it("maps energyType Normal/Special to basic/special", () => {
    expect(matchesFacets(SPECIAL_ENERGY, { energyType: new Set(["special"]) })).toBe(true);
    expect(matchesFacets(SPECIAL_ENERGY, { energyType: new Set(["basic"]) })).toBe(false);
    expect(matchesFacets({ ...SPECIAL_ENERGY, energyType: "Normal" }, { energyType: new Set(["basic"]) })).toBe(true);
  });

  it("derives mechanic from a lower-cased suffix", () => {
    expect(matchesFacets(POKEMON, { mechanic: new Set(["ex"]) })).toBe(true);
    expect(matchesFacets({ ...POKEMON, suffix: "ex" }, { mechanic: new Set(["ex"]) })).toBe(true);
    expect(matchesFacets(SUPPORTER, { mechanic: new Set(["ex"]) })).toBe(false);
  });

  it("normalizes energy names for type, weakness, resistance and attackEnergy", () => {
    expect(matchesFacets(POKEMON, { type: new Set(["water"]) })).toBe(true);
    expect(matchesFacets(POKEMON, { type: new Set(["fire"]) })).toBe(false);
    expect(matchesFacets(POKEMON, { weakness: new Set(["lightning"]) })).toBe(true);
    expect(matchesFacets(POKEMON, { resistance: new Set(["fighting"]) })).toBe(true);
    expect(matchesFacets(POKEMON, { attackEnergy: new Set(["colorless"]) })).toBe(true);
    expect(matchesFacets(POKEMON, { attackEnergy: new Set(["fire"]) })).toBe(false);
    expect(matchesFacets(SUPPORTER, { type: new Set(["water"]) })).toBe(false);
    expect(matchesFacets(SUPPORTER, { attackEnergy: new Set(["water"]) })).toBe(false);
  });

  it("applies inclusive numeric ranges and rejects null values", () => {
    expect(matchesFacets(POKEMON, { hp: { min: 120 } })).toBe(true);
    expect(matchesFacets(POKEMON, { hp: { max: 119 } })).toBe(false);
    expect(matchesFacets(POKEMON, { hp: { max: 130, min: 100 } })).toBe(true);
    expect(matchesFacets(SUPPORTER, { hp: { min: 0 } })).toBe(false);
    expect(matchesFacets(POKEMON, { retreat: { max: 2 } })).toBe(true);
    expect(matchesFacets(POKEMON, { retreat: { max: 1 } })).toBe(false);
    expect(matchesFacets(POKEMON, { attackCostCount: { max: 1 } })).toBe(true);
    expect(matchesFacets(POKEMON, { attackCostCount: { min: 2 } })).toBe(true);
    expect(matchesFacets(POKEMON, { attackCostCount: { min: 3 } })).toBe(false);
    expect(matchesFacets(SUPPORTER, { attackCostCount: { max: 5 } })).toBe(false);
  });

  it("filters on hasAbility, setId and rarity", () => {
    expect(matchesFacets(POKEMON, { hasAbility: true })).toBe(true);
    expect(matchesFacets(SUPPORTER, { hasAbility: true })).toBe(false);
    expect(matchesFacets(SUPPORTER, { hasAbility: false })).toBe(true);
    expect(matchesFacets(POKEMON, { setId: new Set(["sv08"]) })).toBe(true);
    expect(matchesFacets(POKEMON, { setId: new Set(["sv09"]) })).toBe(false);
    expect(matchesFacets(POKEMON, { rarity: new Set(["Double Rare"]) })).toBe(true);
  });

  it("filters on regulationMark case-insensitively normalized lower-case values, with none for null marks", () => {
    expect(matchesFacets(POKEMON, { regulationMark: new Set(["h"]) })).toBe(true);
    expect(matchesFacets(POKEMON, { regulationMark: new Set(["i"]) })).toBe(false);
    expect(matchesFacets({ ...POKEMON, regulationMark: null }, { regulationMark: new Set(["none"]) })).toBe(true);
    expect(matchesFacets({ ...POKEMON, regulationMark: "I" }, { regulationMark: new Set(["i"]) })).toBe(true);
  });

  it("treats basic Energy as always matching a regulationMark filter", () => {
    const basicEnergy = { ...SPECIAL_ENERGY, energyType: "Normal", name: "Grass Energy", regulationMark: null };
    expect(matchesFacets(basicEnergy, { regulationMark: new Set(["h"]) })).toBe(true);
    expect(matchesFacets(basicEnergy, { regulationMark: new Set(["none"]) })).toBe(true);
    expect(matchesFacets(basicEnergy, { regulationMark: new Set(["j"]) })).toBe(true);
  });

  it("matches function selectors by verb, honoring an optional target", () => {
    expect(matchesFacets(POKEMON, { functions: new Set([{ function: "heal" }]) })).toBe(true);
    expect(matchesFacets(POKEMON, { functions: new Set([{ function: "draw" }]) })).toBe(false);
    expect(matchesFacets(POKEMON, { functions: new Set([{ function: "lock", target: "item" }]) })).toBe(true);
    expect(matchesFacets(POKEMON, { functions: new Set([{ function: "lock", target: "retreat" }]) })).toBe(false);
    expect(matchesFacets({ ...POKEMON, entries: [LOCK_ANY] }, { functions: new Set([{ function: "lock", target: "retreat" }]) })).toBe(true);
    expect(matchesFacets(POKEMON, { functions: new Set([{ function: "draw" }, { function: "heal" }]) })).toBe(true);
    expect(matchesFacets(SUPPORTER, { functions: new Set([{ function: "heal" }]) })).toBe(false);
  });
});

describe("hasAnyFacet", () => {
  it("is false for an empty spec or empty sets", () => {
    expect(hasAnyFacet({})).toBe(false);
    expect(hasAnyFacet({ type: new Set() })).toBe(false);
    expect(hasAnyFacet({ type: new Set(["fire"]) })).toBe(true);
    expect(hasAnyFacet({ hasAbility: false })).toBe(true);
    expect(hasAnyFacet({ hp: {} })).toBe(false);
    expect(hasAnyFacet({ hp: { min: 1 } })).toBe(true);
  });
});
