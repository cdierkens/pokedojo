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
 * 3. If exactly one match → return it
 * 4. If multiple matches → pick the one with highest weighted core card overlap;
 *    ties broken by totalWeightedLists, then variantName for determinism
 * 5. If no match → return null (falls back to generic audit)
 */
export function matchArchetype(
  decklist: ParsedDecklist,
  profiles: readonly ArchetypeProfile[],
): ArchetypeMatch | null {
  if (profiles.length === 0) return null;

  const deckCardNames = new Set<string>();
  for (const section of decklist.sections) {
    for (const entry of section.entries) {
      deckCardNames.add(entry.name);
    }
  }

  if (deckCardNames.size === 0) return null;

  const matches: ArchetypeProfile[] = [];

  for (const profile of profiles) {
    if (profile.signatureCards.length === 0) continue;

    let matchCount = 0;
    for (const sig of profile.signatureCards) {
      if (deckCardNames.has(sig)) {
        matchCount += 1;
      }
    }

    if (matchCount === profile.signatureCards.length) {
      matches.push(profile);
    }
  }

  if (matches.length === 0) return null;

  if (matches.length === 1) {
    return { matchScore: 1, profile: matches[0] };
  }

  matches.sort((a, b) => {
    const overlapA = coreOverlap(a, deckCardNames);
    const overlapB = coreOverlap(b, deckCardNames);
    return overlapB - overlapA || b.totalWeightedLists - a.totalWeightedLists || a.variantName.localeCompare(b.variantName);
  });

  return { matchScore: coreOverlap(matches[0], deckCardNames), profile: matches[0] };
}

function coreOverlap(profile: ArchetypeProfile, deckCardNames: ReadonlySet<string>): number {
  let sum = 0;
  for (const core of profile.coreCards) {
    if (deckCardNames.has(core.name)) {
      sum += core.weightedInclusion;
    }
  }
  return sum;
}
