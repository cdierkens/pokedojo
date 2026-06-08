import { Context, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

// --- Service Interface ---

export interface ArchetypeProfileDoc {
  readonly archetype: string;
  readonly clusters: readonly {
    readonly avgInclusion: number;
    readonly cards: readonly {
      readonly avgCopies: number;
      readonly category: "energy" | "pokemon" | "trainer";
      readonly name: string;
      readonly weightedInclusion: number;
    }[];
    readonly id: string;
    readonly role: null | string;
  }[];
  readonly coreCards: readonly {
    readonly avgCopies: number;
    readonly category: "energy" | "pokemon" | "trainer";
    readonly name: string;
    readonly weightedInclusion: number;
  }[];
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly signatureCards: readonly string[];
  readonly totalWeightedLists: number;
  readonly variableCards: readonly {
    readonly avgCopies: number;
    readonly inclusion: number;
    readonly name: string;
  }[];
}

export interface ArchetypeProfileQueries {
  readonly listAll: () => Effect.Effect<readonly ArchetypeProfileDoc[], FirestoreInfraError>;
}

export const ArchetypeProfileQueries = Context.GenericTag<ArchetypeProfileQueries>(
  "@pokedojo/ArchetypeProfileQueries",
);

// --- Error ---

export type ArchetypeProfileQueryError = FirestoreInfraError;
