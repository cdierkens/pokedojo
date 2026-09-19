/**
 * Deck Audit module — archetype matching and deck health analysis.
 */
export { generateCoaching } from "./coaching.js";
export { deriveRoleMap, deriveRoles, type DeriveRolesOptions, VERB_TO_AXIS } from "./derive-roles.js";
export { matchArchetype } from "./matcher.js";
export { buildCardIdMap, buildNormalizedCardMap, cardId, normalizeEnergyName, rekeyRoleMap } from "./normalizer.js";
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
  CoachingNote,
  CoreCard,
  DeckIdentityResult,
  OrphanWarning,
  RadarScore,
} from "./types.js";
