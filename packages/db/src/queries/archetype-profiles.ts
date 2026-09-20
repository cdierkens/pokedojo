import { Context, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

// --- Service Interface ---

export interface ArchetypeProfileDoc {
  readonly archetype: string;
  readonly coreCards: readonly CoreCard[];
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly parentArchetype: string;
  readonly sampleSize?: number;
  readonly signatureCards: readonly string[];
  readonly tierBreakdown?: Readonly<Record<string, number>>;
  readonly totalWeightedLists: number;
  readonly variableCards: readonly VariableCard[];
  readonly variantName: string;
}

export interface ArchetypeProfileQueries {
  readonly listAll: () => Effect.Effect<readonly ArchetypeProfileDoc[], FirestoreInfraError>;
}

export interface CoreCard {
  readonly avgCopies: number;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly name: string;
  readonly weightedInclusion: number;
}

export interface VariableCard {
  readonly avgCopies: number;
  readonly inclusion: number;
  readonly name: string;
}

export const ArchetypeProfileQueries = Context.GenericTag<ArchetypeProfileQueries>(
  "@pokedojo/ArchetypeProfileQueries",
);

// --- Error ---

export type ArchetypeProfileQueryError = FirestoreInfraError;
