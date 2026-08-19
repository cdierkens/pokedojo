import type { CardFunctionEntry } from "@pokedojo/types";

export interface CardFunctionQueryAttributes {
  readonly category?: "pokemon" | "trainer" | "energy";
  readonly stage?: "basic" | "stage1" | "stage2" | null;
  readonly type?: string;
  readonly hpMin?: number;
  readonly hpMax?: number;
  readonly retreatMax?: number;
  readonly rulebox?: boolean;
}

export interface CardFunctionQuery {
  readonly text?: string;
  readonly functions?: readonly { readonly function: string; readonly target?: string }[];
  readonly attributes?: CardFunctionQueryAttributes;
  readonly evolveFrom?: string;
  readonly dexId?: number;
  readonly regMarkMin?: string;
  readonly usageArchetype?: string;
  readonly limit?: number;
}

export type SearchTilt = "none" | "dense" | "sparse" | "structured";

export interface ParsedCardFunctionQuery {
  readonly functions: readonly { readonly function: string; readonly target?: string }[];
  readonly attributes: CardFunctionQueryAttributes;
  readonly freeTextForVector: string;
  readonly tilt: SearchTilt;
}

export interface CardFunctionResult {
  readonly cardId: string;
  readonly name: string;
  readonly category: string | null;
  readonly stage: string | null;
  readonly types: readonly string[] | null;
  readonly regulationMark: string | null;
  readonly setName: string;
  readonly score: number;
  readonly matchedEntries: readonly CardFunctionEntry[];
  readonly matchedArchetypes: readonly { readonly archetype: string; readonly inclusion: number }[];
}
