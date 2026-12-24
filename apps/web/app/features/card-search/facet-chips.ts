import type { FacetSpec, FunctionSelector, NumericRange } from "@pokedojo/logic";
/**
 * Facet presentation: turns a `FacetSpec` into removable chips and back.
 * Pure — the route composes these with the URL codec to build navigation.
 */
import type { CardFunctionVerb } from "@pokedojo/types";

import { CARD_FUNCTION_VERBS } from "@pokedojo/types";

export type FacetChip =
  | { readonly key: "functions"; readonly label: string; readonly selector: FunctionSelector }
  | { readonly key: "hasAbility"; readonly label: string }
  | { readonly key: RangeFacetKey; readonly label: string }
  | { readonly key: SetFacetKey; readonly label: string; readonly value: string };
export interface FacetOption {
  readonly label: string;
  readonly value: string;
}

type RangeFacetKey = "attackCostCount" | "hp" | "retreat";

type SetFacetKey = "attackEnergy" | "category" | "energyType" | "mechanic" | "rarity" | "regulationMark" | "resistance" | "setId" | "stage" | "trainerType" | "type" | "weakness";

const SET_KEYS: readonly SetFacetKey[] = ["category", "trainerType", "type", "stage", "mechanic", "weakness", "resistance", "energyType", "setId", "rarity", "regulationMark", "attackEnergy"];

const RANGE_LABEL: Record<RangeFacetKey, string> = {
  attackCostCount: "Attack cost",
  hp: "HP",
  retreat: "Retreat",
};

const SET_PREFIX: Partial<Record<SetFacetKey, string>> = {
  attackEnergy: "Attacks with",
  energyType: "Energy",
  resistance: "Resists",
  setId: "Set",
  weakness: "Weak to",
};

export const ENERGY_TYPE_OPTIONS: readonly FacetOption[] = [
  "grass", "fire", "water", "lightning", "psychic", "fighting", "darkness", "metal", "dragon", "colorless",
].map((v) => ({ label: titleCase(v), value: v }));

export const CATEGORY_OPTIONS: readonly FacetOption[] = [
  { label: "Pokémon", value: "pokemon" },
  { label: "Trainer", value: "trainer" },
  { label: "Energy", value: "energy" },
];

export const TRAINER_TYPE_OPTIONS: readonly FacetOption[] = [
  { label: "Supporter", value: "supporter" },
  { label: "Item", value: "item" },
  { label: "Tool", value: "tool" },
  { label: "Stadium", value: "stadium" },
];

export const STAGE_OPTIONS: readonly FacetOption[] = [
  { label: "Basic", value: "basic" },
  { label: "Stage 1", value: "stage1" },
  { label: "Stage 2", value: "stage2" },
];

export const MECHANIC_OPTIONS: readonly FacetOption[] = [{ label: "ex", value: "ex" }];

export const FUNCTION_OPTIONS: readonly FacetOption[] = CARD_FUNCTION_VERBS.map((v) => ({ label: verbLabel(v), value: v }));

export function countActiveFacets(spec: FacetSpec): number {
  return facetChips(spec).length;
}

export function facetChips(spec: FacetSpec): readonly FacetChip[] {
  const chips: FacetChip[] = [];
  for (const key of SET_KEYS) {
    for (const value of spec[key] ?? []) chips.push({ key, label: setLabel(key, value), value });
  }
  for (const key of ["hp", "retreat", "attackCostCount"] as const) {
    const range = spec[key];
    if (range !== undefined) chips.push({ key, label: rangeLabel(RANGE_LABEL[key], range) });
  }
  if (spec.hasAbility !== undefined) chips.push({ key: "hasAbility", label: spec.hasAbility ? "Ability" : "No ability" });
  for (const selector of spec.functions ?? []) {
    chips.push({ key: "functions", label: selectorLabel(selector), selector });
  }
  return chips;
}

export function removeFacetChip(spec: FacetSpec, chip: FacetChip): FacetSpec {
  const rest = omit(spec, chip.key);
  if (chip.key === "functions") {
    const next = new Set([...(spec.functions ?? [])].filter((s) => s !== chip.selector));
    return next.size > 0 ? { ...rest, functions: next } : rest;
  }
  if (!("value" in chip)) return rest;
  const next = new Set([...(spec[chip.key] ?? [])].filter((v) => v !== chip.value));
  return next.size > 0 ? { ...rest, [chip.key]: next } : rest;
}

function omit(spec: FacetSpec, key: keyof FacetSpec): FacetSpec {
  const out: { -readonly [K in keyof FacetSpec]?: FacetSpec[K] } = { ...spec };
  delete out[key];
  return out;
}

function rangeLabel(name: string, range: NumericRange): string {
  if (range.min !== undefined && range.max !== undefined) return `${name} ${range.min}–${range.max}`;
  if (range.min !== undefined) return `${name} ≥ ${range.min}`;
  if (range.max !== undefined) return `${name} ≤ ${range.max}`;
  return name;
}

function selectorLabel(selector: FunctionSelector): string {
  const verb = verbLabel(selector.function);
  return selector.target === undefined ? verb : `${verb} → ${selector.target}`;
}

function setLabel(key: SetFacetKey, value: string): string {
  if (key === "regulationMark") return value === "none" ? "No mark" : `Regulation ${value.toUpperCase()}`;
  const pretty = key === "mechanic" ? value : key === "setId" || key === "rarity" ? value : titleCase(value);
  const prefix = SET_PREFIX[key];
  return prefix === undefined ? pretty : `${prefix} ${pretty}`;
}

function titleCase(value: string): string {
  if (value === "stage1") return "Stage 1";
  if (value === "stage2") return "Stage 2";
  if (value === "pokemon") return "Pokémon";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function verbLabel(verb: CardFunctionVerb): string {
  return verb.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}
