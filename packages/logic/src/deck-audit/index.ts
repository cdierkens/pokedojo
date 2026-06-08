/**
 * Deck Audit module — archetype matching and deck health analysis.
 */
export { auditDeck } from "./auditor.js";
export { basilAudit } from "./basil-roles.js";
export type { BasilAuditResult, BasilCategory } from "./basil-roles.js";
export { matchArchetype } from "./matcher.js";
export type {
  ArchetypeMatch,
  ArchetypeProfile,
  ClusterAuditItem,
  ClusterCard,
  CoreCard,
  CoreMissingItem,
  DeckAudit,
  LabeledCluster,
  UnusualCardItem,
} from "./types.js";
