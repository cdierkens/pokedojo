import { Context, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

// --- Service Interface ---

export interface ArchetypeProfileDoc {
  readonly archetype: string;
  readonly variantName: string;
  readonly parentArchetype: string;
  readonly coreCards: readonly CoreCard[];
  readonly signatureCards: readonly string[];
  readonly variableCards: readonly VariableCard[];
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly totalWeightedLists: number;
}

export interface CoreCard {
  readonly name: string;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly avgCopies: number;
  readonly weightedInclusion: number;
}

export interface VariableCard {
  readonly name: string;
  readonly inclusion: number;
  readonly avgCopies: number;
}

export interface ArchetypeProfileQueries {
  readonly listAll: () => Effect.Effect<readonly ArchetypeProfileDoc[], FirestoreInfraError>;
}

export const ArchetypeProfileQueries = Context.GenericTag<ArchetypeProfileQueries>(
  "@pokedojo/ArchetypeProfileQueries",
);

// --- Error ---

export type ArchetypeProfileQueryError = FirestoreInfraError;
