/**
 * Archetype Profiler types — shared across all passes and the deck-audit logic.
 */

// ---------------------------------------------------------------------------
// Pipeline intermediate types
// ---------------------------------------------------------------------------

export interface ArchetypeClusterResult {
  readonly archetype: string;
  readonly clusters: CardCluster[];
  readonly coreCards: CoreCard[];
  readonly signatureCards: readonly string[];
  readonly totalWeightedLists: number;
  readonly variableCards: VariableCard[];
}

export interface ArchetypeMatch {
  readonly archetype: string;
  readonly confidence: "exact" | "partial";
  readonly profile: ArchetypeProfile;
}

// ---------------------------------------------------------------------------
// Pass 2 output: Cluster results per archetype
// ---------------------------------------------------------------------------

export interface ArchetypeProfile {
  readonly archetype: string;
  readonly clusters: LabeledCluster[];
  readonly coreCards: CoreCard[];
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly signatureCards: readonly string[];
  readonly totalWeightedLists: number;
  readonly variableCards: VariableCard[];
}

export interface CardCluster {
  readonly avgInclusion: number;
  readonly cards: ClusterCard[];
  readonly id: string;
}

export interface ClusterAuditItem {
  readonly cluster: LabeledCluster;
  readonly missingCards: readonly { name: string; recommendedCopies: number }[];
  readonly present: boolean;
  readonly status: "complete" | "missing" | "partial";
}

export interface ClusterCard {
  readonly avgCopies: number;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly name: string;
  readonly weightedInclusion: number;
}

export interface CoreCard {
  readonly avgCopies: number;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly name: string;
  readonly weightedInclusion: number;
}

// ---------------------------------------------------------------------------
// Pass 3 output: Labeled profiles (final pipeline output)
// ---------------------------------------------------------------------------

export interface CoreMissingItem {
  readonly expectedCopies: number;
  readonly name: string;
  readonly reason: string;
}

export interface DeckAudit {
  readonly archetype: string;
  readonly clusterAnalysis: ClusterAuditItem[];
  readonly coreMissing: CoreMissingItem[];
  readonly unusualCards: UnusualCardItem[];
}

// ---------------------------------------------------------------------------
// Deck Audit types (consumed by packages/logic)
// ---------------------------------------------------------------------------

export interface DeckCard {
  readonly category: "energy" | "pokemon" | "trainer";
  readonly count: number;
  readonly name: string;
  readonly number: string;
  readonly set: string;
}

export interface LabeledCluster {
  readonly avgInclusion: number;
  readonly cards: ClusterCard[];
  readonly id: string;
  readonly role: null | string;
}

export interface UnusualCardItem {
  readonly name: string;
  readonly note: string;
}

export interface VariableCard {
  readonly avgCopies: number;
  readonly inclusion: number;
  readonly name: string;
}

/** A decklist item enriched with its computed weight (output of Pass 1) */
export interface WeightedDecklistItem {
  readonly archetype: string;
  readonly cards: readonly DeckCard[];
  readonly placement: number;
  readonly player: string;
  readonly sourceItemId: string;
  readonly tournamentDate: string;
  readonly tournamentName: string;
  readonly weight: number;
}
