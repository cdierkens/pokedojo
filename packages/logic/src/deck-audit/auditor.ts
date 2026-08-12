/**
 * Deck Auditor — compares a user's decklist against a matched archetype profile.
 *
 * Pure function, no side effects.
 */
import type { ParsedDecklist } from "../decklist/types.js";
import type { ArchetypeProfile, DeckAuditResult, UnusualCardItem } from "./types.js";

import { detectOrphans } from "./orphans.js";

const CORE_THRESHOLD = 0.7;

/**
 * Audit a user's decklist against an archetype profile.
 *
 * Produces:
 * - missingCore: Core cards with weightedInclusion >= 0.7 not in decklist
 * - unusualCards: Cards not typically seen in this archetype
 * - orphans: Cards missing key partners
 */
export function auditDeck(
  decklist: ParsedDecklist,
  profile: ArchetypeProfile,
  matchScore: number,
): DeckAuditResult {
  const userCards = new Map<string, number>();
  for (const section of decklist.sections) {
    for (const entry of section.entries) {
      userCards.set(entry.name, (userCards.get(entry.name) ?? 0) + entry.count);
    }
  }

  const missingCore: string[] = [];
  for (const core of profile.coreCards) {
    if (core.weightedInclusion >= CORE_THRESHOLD && !userCards.has(core.name)) {
      missingCore.push(core.name);
    }
  }

  const knownCards = new Set<string>();
  for (const core of profile.coreCards) {
    knownCards.add(core.name);
  }
  for (const vc of profile.variableCards) {
    knownCards.add(vc.name);
  }

  const unusualCards: UnusualCardItem[] = [];
  for (const [name] of userCards) {
    if (!knownCards.has(name)) {
      if (name.includes("Energy") && name.includes("Basic")) continue;

      unusualCards.push({
        name,
        note: "Not commonly seen in this archetype — tech choice or potential cut",
      });
    }
  }

  const orphans = detectOrphans(decklist, profile);

  return {
    archetypeName: profile.variantName,
    matchScore,
    missingCore,
    orphans,
    unusualCards,
  };
}
