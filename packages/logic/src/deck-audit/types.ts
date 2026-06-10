/**
 * Deck Audit types — shared between the ingest pipeline and logic layer.
 *
 * These are duplicated here (not imported from ingest) because packages/logic
 * must remain free of side-effect dependencies.
 */

// ─── Deck Identity Radar Types ───────────────────────────────────────────────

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

/** The 7 strategic axes of a deck's identity */
export type AxisId =
  | "consistency-setup"
  | "disruption-control"
  | "draw-search"
  | "energy-accel"
  | "gust-targeting"
  | "recovery-tech"
  | "switching-mobility";

/** A card's contribution to a strategic axis */
export interface CardRoleEntry {
  readonly axis: AxisId;
  readonly strength: number; // 1-10
}

/** Role classification stored in the `card_roles` Firestore collection, keyed by card ID */
export interface CardRoles {
  readonly classifiedAt: string;
  readonly classifiedBy: "llm" | "manual";
  readonly roles: readonly CardRoleEntry[];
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

// ─── Legacy Types (to be removed after migration) ───────────────────────────

/** A coaching insight about the deck's strategic shape */
export interface CoachingNote {
  readonly relatedAxes: readonly AxisId[];
  readonly text: string;
  readonly type: "strength" | "suggestion" | "trade-off";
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

/** Complete result of the Deck Identity Radar analysis */
export interface DeckIdentityResult {
  readonly archetypeOverlay?: {
    readonly archetype: string;
    readonly confidence: "exact" | "partial";
    readonly radar: readonly RadarScore[];
  };
  readonly coaching: readonly CoachingNote[];
  readonly orphans: readonly OrphanWarning[];
  readonly radar: readonly RadarScore[];
  readonly unclassifiedCards: readonly string[];
}

export interface LabeledCluster {
  readonly avgInclusion: number;
  readonly cards: ClusterCard[];
  readonly id: string;
  readonly role: null | string;
}

/** A detected card contradiction / orphan */
export interface OrphanWarning {
  readonly card: string;
  readonly issue: string;
  readonly suggestion: string;
}

/** A single axis score in the radar chart */
export interface RadarScore {
  readonly academyLink: string;
  readonly axis: AxisId;
  readonly label: string;
  readonly rawScore: number;
  readonly score: number; // 0-10 normalized
  readonly topContributors: readonly string[];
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
