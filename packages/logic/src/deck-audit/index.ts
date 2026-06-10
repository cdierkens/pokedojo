/**
 * Deck Audit module — archetype matching and deck health analysis.
 */
export { generateCoaching } from "./coaching.js";
export { matchArchetype } from "./matcher.js";
export { buildCardIdMap, buildNormalizedCardMap, cardId, normalizeEnergyName } from "./normalizer.js";
export { detectOrphans } from "./orphans.js";
export { computeOverlay } from "./overlay.js";
export type { OverlayCoreCard } from "./overlay.js";
export { AXIS_CONFIG, scoreDeck } from "./scorer.js";
export type { CardRoleMap } from "./scorer.js";
export type {
  ArchetypeMatch,
  ArchetypeProfile,
  AxisId,
  CardRoleEntry,
  CardRoles,
  ClusterCard,
  CoachingNote,
  CoreCard,
  DeckIdentityResult,
  LabeledCluster,
  OrphanWarning,
  RadarScore,
} from "./types.js";
