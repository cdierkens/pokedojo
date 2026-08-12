/**
 * Archetype Profiler pipeline types.
 */

/** Core card — present in >= coreThreshold of weighted decks */
export interface CoreCard {
  readonly name: string;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly avgCopies: number;
  readonly weightedInclusion: number;
}

/** Variable card — present in minInclusion..maxInclusion of weighted decks */
export interface VariableCard {
  readonly name: string;
  readonly inclusion: number;
  readonly avgCopies: number;
}

/** Weighted decklist item — output of pass-filter-weight */
export interface WeightedDecklistItem {
  readonly archetype: string;
  readonly cards: readonly { category: "energy" | "pokemon" | "trainer"; count: number; name: string; number: string; set: string }[];
  readonly placement: number;
  readonly player: string;
  readonly sourceItemId: string;
  readonly tournamentDate: string;
  readonly tournamentName: string;
  readonly weight: number;
}

/** Final archetype profile — output of pass-group-variant */
export interface ArchetypeProfile {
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
