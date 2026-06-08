/**
 * Deck Audit types — shared between the ingest pipeline and logic layer.
 *
 * These are duplicated here (not imported from ingest) because packages/logic
 * must remain free of side-effect dependencies.
 */

export interface ArchetypeMatch {
  readonly archetype: string;
  readonly confidence: "exact" | "partial";
  readonly profile: ArchetypeProfile;
}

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
