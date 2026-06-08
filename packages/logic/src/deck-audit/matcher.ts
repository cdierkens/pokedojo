/**
 * Archetype Matcher — identifies which archetype profile matches a user's decklist.
 *
 * Pure function, no side effects.
 */
import type { ParsedDecklist } from "../decklist/types.js";
import type { ArchetypeMatch, ArchetypeProfile } from "./types.js";

/**
 * Match a user's decklist to the best-fitting archetype profile.
 *
 * Logic:
 * 1. Extract all card names from user's decklist
 * 2. For each profile, check if ALL signatureCards are present
 * 3. If exactly one match → return with confidence "exact"
 * 4. If multiple matches → pick the most specific (most signature cards);
 *    ties broken by archetype name for determinism
 * 5. If no match → return null (falls back to generic audit)
 */
export function matchArchetype(
  decklist: ParsedDecklist,
  profiles: readonly ArchetypeProfile[],
): ArchetypeMatch | null {
  if (profiles.length === 0) return null;

  // Extract all card names from the user's decklist
  const deckCardNames = new Set<string>();
  for (const section of decklist.sections) {
    for (const entry of section.entries) {
      deckCardNames.add(entry.name);
    }
  }

  if (deckCardNames.size === 0) return null;

  // Score each profile by signature card overlap
  const matches: { matchCount: number; profile: ArchetypeProfile; total: number }[] = [];

  for (const profile of profiles) {
    if (profile.signatureCards.length === 0) continue;

    let matchCount = 0;
    for (const sig of profile.signatureCards) {
      if (deckCardNames.has(sig)) {
        matchCount += 1;
      }
    }

    // All signature cards must be present for a valid match
    if (matchCount === profile.signatureCards.length) {
      matches.push({ matchCount, profile, total: profile.signatureCards.length });
    }
  }

  if (matches.length === 0) return null;

  if (matches.length === 1) {
    return {
      archetype: matches[0].profile.archetype,
      confidence: "exact",
      profile: matches[0].profile,
    };
  }

  // Multiple matches — pick highest total signature cards (more specific wins)
  // Secondary sort by archetype name for deterministic tie-breaking
  matches.sort((a, b) => b.total - a.total || a.profile.archetype.localeCompare(b.profile.archetype));
  return {
    archetype: matches[0].profile.archetype,
    confidence: "partial",
    profile: matches[0].profile,
  };
}
