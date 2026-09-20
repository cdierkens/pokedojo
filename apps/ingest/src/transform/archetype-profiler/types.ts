/**
 * Archetype Profiler pipeline types.
 */

/** Final archetype profile — output of pass-group-variant */
export interface ArchetypeProfile {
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

/** Core card — present in >= coreThreshold of weighted decks */
export interface CoreCard {
  readonly avgCopies: number;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly name: string;
  readonly weightedInclusion: number;
}

/** Variable card — present in minInclusion..maxInclusion of weighted decks */
export interface VariableCard {
  readonly avgCopies: number;
  readonly inclusion: number;
  readonly name: string;
}

/** Weighted decklist item — output of pass-filter-weight */
export interface WeightedDecklistItem {
  readonly archetype: string;
  readonly cards: readonly { category: "energy" | "pokemon" | "trainer"; count: number; name: string; number: string; set: string }[];
  readonly eventTier?: string;
  readonly placement: number;
  readonly platform?: string;
  readonly player: string;
  readonly sourceItemId: string;
  readonly tournamentDate: string;
  readonly tournamentId?: string;
  readonly tournamentName: string;
  readonly tournamentUrl?: string;
  readonly variantName: string;
  readonly weight: number;
}
