/**
 * Facets — hard filters on the card pool. Pure: OR within a facet, AND across.
 * Normalization of stored card values (casing, tcgdex energy labels) happens
 * here so callers pass canonical lower-case values only.
 */
import type { CardFunctionEntry } from "@pokedojo/types";

import type { FacetSpec, FunctionSelector, NumericRange } from "./types.js";

import { normalizeEnergyType } from "./energy-type.js";

/** The card fields facets read, plus its function classification. */
export interface FacetCardInput {
  readonly abilities: null | readonly { readonly name?: string }[];
  readonly attacks: null | readonly { readonly cost?: readonly string[] }[];
  readonly category: null | string;
  readonly energyType: null | string;
  readonly entries: readonly CardFunctionEntry[];
  readonly hp: null | number;
  readonly rarity: null | string;
  readonly resistances: null | readonly { readonly type?: string }[];
  readonly retreat: null | number;
  readonly setId: null | string;
  readonly stage: null | string;
  readonly suffix: null | string;
  readonly trainerType: null | string;
  readonly types: null | readonly string[];
  readonly weaknesses: null | readonly { readonly type?: string }[];
}

const ENERGY_TYPE_LABELS: Readonly<Record<string, "basic" | "special">> = {
  normal: "basic",
  special: "special",
};

type MergedFacets = { readonly [K in keyof Required<FacetSpec>]: Required<FacetSpec>[K] | undefined };

export function entryMatchesSelector(entry: CardFunctionEntry, selector: FunctionSelector): boolean {
  if (entry.function !== selector.function) return false;
  if (selector.target === undefined) return true;
  if (entry.target === null) return true;
  return entry.target.toLowerCase() === selector.target.toLowerCase();
}

export function hasAnyFacet(spec: FacetSpec): boolean {
  for (const value of Object.values(spec)) {
    if (value === undefined) continue;
    if (value instanceof Set) {
      if (value.size > 0) return true;
      continue;
    }
    if (typeof value === "boolean") return true;
    if (isRange(value) && (value.min !== undefined || value.max !== undefined)) return true;
  }
  return false;
}

export function matchesFacets(card: FacetCardInput, spec: FacetSpec): boolean {
  if (!setMatches(spec.category, lower(card.category))) return false;
  if (!setMatches(spec.stage, lower(card.stage))) return false;
  if (!setMatches(spec.trainerType, lower(card.trainerType))) return false;
  if (!setMatches(spec.energyType, energyTypeLabel(card.energyType))) return false;
  if (!setMatches(spec.mechanic, lower(card.suffix))) return false;
  if (!setMatches(spec.setId, card.setId ?? undefined)) return false;
  if (!setMatches(spec.rarity, card.rarity ?? undefined)) return false;

  if (!anyMatches(spec.type, (card.types ?? []).map(normalizeEnergyType))) return false;
  if (!anyMatches(spec.weakness, (card.weaknesses ?? []).map((w) => normalizeEnergyType(w.type)))) return false;
  if (!anyMatches(spec.resistance, (card.resistances ?? []).map((r) => normalizeEnergyType(r.type)))) return false;
  if (!anyMatches(spec.attackEnergy, (card.attacks ?? []).flatMap((a) => (a.cost ?? []).map(normalizeEnergyType)))) {
    return false;
  }

  if (!inRange(spec.hp, card.hp)) return false;
  if (!inRange(spec.retreat, card.retreat)) return false;
  if (!hasAttackCostIn(spec.attackCostCount, card.attacks)) return false;

  if (spec.hasAbility !== undefined && ((card.abilities?.length ?? 0) > 0) !== spec.hasAbility) return false;

  if (spec.functions !== undefined && spec.functions.size > 0) {
    let matched = false;
    for (const selector of spec.functions) {
      if (card.entries.some((e) => entryMatchesSelector(e, selector))) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }

  return true;
}

/** Per-key merge: sets union, ranges widen, `hasAbility` takes the right side. */
export function unionFacets(a: FacetSpec, b: FacetSpec): FacetSpec {
  const merged: MergedFacets = {
    attackCostCount: widenRange(a.attackCostCount, b.attackCostCount),
    attackEnergy: unionSet(a.attackEnergy, b.attackEnergy),
    category: unionSet(a.category, b.category),
    energyType: unionSet(a.energyType, b.energyType),
    functions: unionSelectors(a.functions, b.functions),
    hasAbility: b.hasAbility ?? a.hasAbility,
    hp: widenRange(a.hp, b.hp),
    mechanic: unionSet(a.mechanic, b.mechanic),
    rarity: unionSet(a.rarity, b.rarity),
    resistance: unionSet(a.resistance, b.resistance),
    retreat: widenRange(a.retreat, b.retreat),
    setId: unionSet(a.setId, b.setId),
    stage: unionSet(a.stage, b.stage),
    trainerType: unionSet(a.trainerType, b.trainerType),
    type: unionSet(a.type, b.type),
    weakness: unionSet(a.weakness, b.weakness),
  };
  return {
    ...(merged.attackCostCount !== undefined ? { attackCostCount: merged.attackCostCount } : {}),
    ...(merged.attackEnergy !== undefined ? { attackEnergy: merged.attackEnergy } : {}),
    ...(merged.category !== undefined ? { category: merged.category } : {}),
    ...(merged.energyType !== undefined ? { energyType: merged.energyType } : {}),
    ...(merged.functions !== undefined ? { functions: merged.functions } : {}),
    ...(merged.hasAbility !== undefined ? { hasAbility: merged.hasAbility } : {}),
    ...(merged.hp !== undefined ? { hp: merged.hp } : {}),
    ...(merged.mechanic !== undefined ? { mechanic: merged.mechanic } : {}),
    ...(merged.rarity !== undefined ? { rarity: merged.rarity } : {}),
    ...(merged.resistance !== undefined ? { resistance: merged.resistance } : {}),
    ...(merged.retreat !== undefined ? { retreat: merged.retreat } : {}),
    ...(merged.setId !== undefined ? { setId: merged.setId } : {}),
    ...(merged.stage !== undefined ? { stage: merged.stage } : {}),
    ...(merged.trainerType !== undefined ? { trainerType: merged.trainerType } : {}),
    ...(merged.type !== undefined ? { type: merged.type } : {}),
    ...(merged.weakness !== undefined ? { weakness: merged.weakness } : {}),
  };
}

function anyMatches(facet: ReadonlySet<string> | undefined, values: readonly (string | undefined)[]): boolean {
  if (facet === undefined || facet.size === 0) return true;
  return values.some((v) => v !== undefined && facet.has(v));
}

function energyTypeLabel(raw: null | string): string | undefined {
  const key = lower(raw);
  return key === undefined ? undefined : ENERGY_TYPE_LABELS[key];
}

/** "Has an attack whose cost count is in range" — some(), not the card's max. */
function hasAttackCostIn(range: NumericRange | undefined, attacks: FacetCardInput["attacks"]): boolean {
  if (range === undefined || (range.min === undefined && range.max === undefined)) return true;
  return (attacks ?? []).some((a) => inRange(range, a.cost?.length ?? 0));
}

function inRange(range: NumericRange | undefined, value: null | number): boolean {
  if (range === undefined || (range.min === undefined && range.max === undefined)) return true;
  if (value === null) return false;
  if (range.min !== undefined && value < range.min) return false;
  if (range.max !== undefined && value > range.max) return false;
  return true;
}

function isRange(value: unknown): value is NumericRange {
  return typeof value === "object" && value !== null && !(value instanceof Set);
}

function lower(value: null | string): string | undefined {
  return value === null ? undefined : value.toLowerCase();
}

function setMatches(facet: ReadonlySet<string> | undefined, value: string | undefined): boolean {
  if (facet === undefined || facet.size === 0) return true;
  return value !== undefined && facet.has(value);
}

function unionSelectors(
  a: ReadonlySet<FunctionSelector> | undefined,
  b: ReadonlySet<FunctionSelector> | undefined,
): ReadonlySet<FunctionSelector> | undefined {
  if (a === undefined && b === undefined) return undefined;
  const byKey = new Map<string, FunctionSelector>();
  for (const s of [...(a ?? []), ...(b ?? [])]) {
    byKey.set(`${s.function}:${s.target?.toLowerCase() ?? ""}`, s);
  }
  return new Set(byKey.values());
}

function unionSet<T>(a: ReadonlySet<T> | undefined, b: ReadonlySet<T> | undefined): ReadonlySet<T> | undefined {
  if (a === undefined && b === undefined) return undefined;
  return new Set([...(a ?? []), ...(b ?? [])]);
}

function widenRange(a: NumericRange | undefined, b: NumericRange | undefined): NumericRange | undefined {
  if (a === undefined && b === undefined) return undefined;
  const mins = [a?.min, b?.min].filter((v): v is number => v !== undefined);
  const maxs = [a?.max, b?.max].filter((v): v is number => v !== undefined);
  return {
    ...(maxs.length > 0 ? { max: Math.max(...maxs) } : {}),
    ...(mins.length > 0 ? { min: Math.min(...mins) } : {}),
  };
}
