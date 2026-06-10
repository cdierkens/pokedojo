/**
 * Deck Audit module — archetype matching and deck health analysis.
 */
export { auditDeck } from "./auditor.js";
export { basilAudit } from "./basil-roles.js";
export type { BasilAuditResult, BasilCategory } from "./basil-roles.js";
export { generateCoaching } from "./coaching.js";
export { matchArchetype } from "./matcher.js";
export { buildNormalizedCardMap, normalizeEnergyName } from "./normalizer.js";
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
  ClusterAuditItem,
  ClusterCard,
  CoachingNote,
  CoreCard,
  CoreMissingItem,
  DeckAudit,
  DeckIdentityResult,
  LabeledCluster,
  OrphanWarning,
  RadarScore,
  UnusualCardItem,
} from "./types.js";
