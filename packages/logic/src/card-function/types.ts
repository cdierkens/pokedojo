import type { CardFunctionEntry, CardFunctionVerb } from "@pokedojo/types";

import type { Format } from "../format/format.js";

/** The card's face — everything needed to render it like a physical card. */
export interface CardFace {
  readonly abilities: null | readonly CardFaceAbility[];
  readonly attacks: null | readonly CardFaceAttack[];
  readonly effect: null | string;
  readonly energyType: null | string;
  readonly evolveFrom: null | string;
  readonly hp: null | number;
  readonly image: null | string;
  readonly localId: null | string;
  readonly name: string;
  readonly rarity: null | string;
  readonly regulationMark: null | string;
  readonly resistances: null | readonly CardFaceResistance[];
  readonly retreat: null | number;
  readonly setId: null | string;
  readonly setName: string;
  readonly stage: null | string;
  readonly subtypes: null | readonly string[];
  readonly suffix: null | string;
  readonly trainerType: null | string;
  readonly types: null | readonly string[];
  readonly weaknesses: null | readonly CardFaceWeakness[];
}

export interface CardFaceAbility {
  readonly effect?: string;
  readonly name?: string;
  readonly type?: string;
}

export interface CardFaceAttack {
  readonly cost?: readonly string[];
  readonly damage?: string;
  readonly effect?: string;
  readonly name?: string;
}

export interface CardFaceResistance {
  readonly type?: string;
  readonly value?: string;
}

export interface CardFaceWeakness {
  readonly type?: string;
  readonly value?: string;
}

export interface CardFunctionQuery {
  /** Filters the user clicked. A key `textFacets` also asserts is overridden. */
  readonly facets?: FacetSpec;
  /** When true, `text` drives dense/sparse retrieval only; the parser is skipped. */
  readonly facetsMaterialized?: boolean;
  readonly format: Format;
  /** Parser-stripped text to embed for a materialized query. Ignored before materialization. */
  readonly freeTextForVector?: string;
  readonly limit?: number;
  readonly text?: string;
  /** `key:value` ids within `textFacets` the user has revoked. */
  readonly textExclusions?: ReadonlySet<string>;
  /**
   * Facets the parser read out of `text`. Authoritative per key: a clicked
   * facet for the same key is retained but inactive. Ignored before
   * materialization, when the parser re-derives them.
   */
  readonly textFacets?: FacetSpec;
  /** Parser ranking tilt for a materialized query. Ignored before materialization. */
  readonly tilt?: SearchTilt;
  readonly usageArchetype?: string;
}

export interface CardFunctionResult {
  readonly card: CardFace;
  readonly cardId: string;
  readonly category: null | string;
  readonly matchedArchetypes: readonly { readonly archetype: string; readonly inclusion: number }[];
  readonly matchedEntries: readonly CardFunctionEntry[];
  readonly name: string;
  /** 0..1 — how much this card is actually played across the meta. */
  readonly playRate: number;
  readonly regulationMark: null | string;
  readonly score: number;
  readonly setName: string;
  readonly stage: null | string;
  readonly types: null | readonly string[];
}

export interface CardFunctionSearchResponse {
  /** Parser-stripped text for dense/sparse retrieval; set only when parsing succeeds. */
  readonly parsedFreeTextForVector?: string;
  /** Parser ranking tilt; set only when parsing succeeds. */
  readonly parsedTilt?: SearchTilt;
  readonly results: readonly CardFunctionResult[];
  /**
   * The query's own facets as actually applied, after the user's revocations.
   * Empty when there is no query, or when the parse failed.
   */
  readonly textFacets: FacetSpec;
  /** Distinct names matching after facets, before `limit`. */
  readonly totalMatching: number;
}

/**
 * Hard, server-side filters on the card pool. Values within one facet OR
 * together; different facets AND. Empty spec matches everything.
 * Set values are canonical lower-case (energy types via `normalizeEnergyType`).
 */
export interface FacetSpec {
  /** Card has an attack whose energy-cost count is in range. */
  readonly attackCostCount?: NumericRange;
  /** Card has an attack whose cost includes this energy. */
  readonly attackEnergy?: ReadonlySet<string>;
  readonly category?: ReadonlySet<"energy" | "pokemon" | "trainer">;
  readonly energyType?: ReadonlySet<"basic" | "special">;
  readonly functions?: ReadonlySet<FunctionSelector>;
  readonly hasAbility?: boolean;
  readonly hp?: NumericRange;
  /** Lower-cased `card.suffix` — `ex` today. */
  readonly mechanic?: ReadonlySet<string>;
  readonly rarity?: ReadonlySet<string>;
  readonly resistance?: ReadonlySet<string>;
  readonly retreat?: NumericRange;
  readonly setId?: ReadonlySet<string>;
  readonly stage?: ReadonlySet<"basic" | "stage1" | "stage2">;
  readonly trainerType?: ReadonlySet<"item" | "stadium" | "supporter" | "tool">;
  readonly type?: ReadonlySet<string>;
  readonly weakness?: ReadonlySet<string>;
}

/** A function verb, optionally narrowed to a target ("lock" vs "lock:item"). */
export interface FunctionSelector {
  readonly function: CardFunctionVerb;
  readonly target?: string;
}

export interface NumericRange {
  readonly max?: number;
  readonly min?: number;
}

export interface ParsedCardFunctionQuery {
  readonly facets: FacetSpec;
  readonly freeTextForVector: string;
  readonly tilt: SearchTilt;
}

export const SEARCH_TILTS = ["dense", "none", "sparse", "structured"] as const;

export type SearchTilt = "dense" | "none" | "sparse" | "structured";
