/**
 * Facets — hard filters on the card pool. Pure: OR within a facet, AND across.
 * Normalization of stored card values (casing, tcgdex energy labels) happens
 * here so callers pass canonical lower-case values only.
 */
import type { CardFunctionEntry } from "@pokedojo/types";

import type { FacetSpec, FunctionSelector, NumericRange } from "./types.js";

import { isBasicEnergyName } from "../decklist/basic-energy.js";
import { normalizeEnergyType } from "./energy-type.js";

/** The card fields facets read, plus its function classification. */
export interface FacetCardInput {
  readonly abilities: null | readonly { readonly name?: string }[];
  readonly attacks: null | readonly { readonly cost?: readonly string[] }[];
  readonly category: null | string;
  readonly energyType: null | string;
  readonly entries: readonly CardFunctionEntry[];
  readonly hp: null | number;
  readonly name: string;
  readonly rarity: null | string;
  readonly regulationMark: null | string;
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
  if (
    spec.regulationMark !== undefined &&
    spec.regulationMark.size > 0 &&
    !isBasicEnergyName(card.name) &&
    !spec.regulationMark.has(lower(card.regulationMark) ?? "none")
  )
    return false;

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


