import type { CardFunctionEntry } from "@pokedojo/types";

export interface CardFunctionQuery {
  readonly attributes?: CardFunctionQueryAttributes;
  readonly dexId?: number;
  readonly evolveFrom?: string;
  readonly functions?: readonly { readonly function: string; readonly target?: string }[];
  readonly limit?: number;
  readonly regMarkMin?: string;
  readonly text?: string;
  readonly usageArchetype?: string;
}

export interface CardFunctionQueryAttributes {
  readonly category?: "energy" | "pokemon" | "trainer";
  readonly hpMax?: number;
  readonly hpMin?: number;
  readonly retreatMax?: number;
  readonly rulebox?: boolean;
  readonly stage?: "basic" | "stage1" | "stage2" | null;
  readonly type?: string;
}

export interface CardFunctionResult {
  readonly cardId: string;
  readonly category: null | string;
  readonly matchedArchetypes: readonly { readonly archetype: string; readonly inclusion: number }[];
  readonly matchedEntries: readonly CardFunctionEntry[];
  readonly name: string;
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
