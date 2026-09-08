import type { CardFunctionEntry } from "@pokedojo/types";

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
  readonly attributes?: CardFunctionQueryAttributes;
  readonly dexId?: number;
  readonly evolveFrom?: string;
  readonly functions?: readonly { readonly function: string; readonly target?: string }[];
  readonly limit?: number;
  readonly regMarkMax?: string;
  readonly regMarkMin?: string;
  readonly text?: string;
  readonly usageArchetype?: string;
}

export interface CardFunctionQueryAttributes {
  /** Attack cost energy type — a card has an attack that costs this energy. Normalized at match time. */
  readonly attackEnergy?: string;
  readonly category?: "energy" | "pokemon" | "trainer";
  readonly hpMax?: number;
  readonly hpMin?: number;
  readonly retreatMax?: number;
  readonly stage?: "basic" | "stage1" | "stage2" | null;
  readonly type?: string;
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

export interface ParsedCardFunctionQuery {
  readonly attributes: CardFunctionQueryAttributes;
  readonly freeTextForVector: string;
  readonly functions: readonly { readonly function: string; readonly target?: string }[];
  readonly tilt: SearchTilt;
}

export type SearchTilt = "dense" | "none" | "sparse" | "structured";
