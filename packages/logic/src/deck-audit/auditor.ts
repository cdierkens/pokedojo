/**
 * Deck Auditor — compares a user's decklist against a matched archetype profile.
 *
 * Pure function, no side effects.
 */
import type { ParsedDecklist } from "../decklist/types.js";
import type { ArchetypeProfile, ClusterAuditItem, CoreMissingItem, DeckAudit, UnusualCardItem } from "./types.js";

/**
 * Audit a user's decklist against an archetype profile.
 *
 * Produces:
 * - coreMissing: Essential cards the deck is lacking
 * - clusterAnalysis: Status of each functional cluster (complete/partial/missing)
 * - unusualCards: Cards not typically seen in this archetype
 */
export function auditDeck(
  decklist: ParsedDecklist,
  profile: ArchetypeProfile,
): DeckAudit {
  // Build a map of card name → count in user's deck
  const userCards = new Map<string, number>();
  for (const section of decklist.sections) {
    for (const entry of section.entries) {
      userCards.set(entry.name, (userCards.get(entry.name) ?? 0) + entry.count);
    }
  }

  // 1. Core card analysis
  const coreMissing: CoreMissingItem[] = [];
  for (const core of profile.coreCards) {
    const userCount = userCards.get(core.name) ?? 0;
    if (userCount === 0) {
      coreMissing.push({
        expectedCopies: Math.round(core.avgCopies),
        name: core.name,
        reason: `${Math.round(core.weightedInclusion * 100)}% of winning lists run ${Math.round(core.avgCopies)} copies`,
      });
    }
  }

  // 2. Cluster analysis
  const clusterAnalysis: ClusterAuditItem[] = [];
  for (const cluster of profile.clusters) {
    const presentCards = cluster.cards.filter((c) => userCards.has(c.name));
    const missingCards = cluster.cards
      .filter((c) => !userCards.has(c.name))
      .map((c) => ({ name: c.name, recommendedCopies: Math.round(c.avgCopies) }));

    let status: "complete" | "missing" | "partial";
    if (missingCards.length === 0) {
      status = "complete";
    } else if (presentCards.length === 0) {
      status = "missing";
    } else {
      status = "partial";
    }

    clusterAnalysis.push({
      cluster,
      missingCards,
      present: presentCards.length > 0,
      status,
    });
  }

  // 3. Unusual cards — in user's deck but not in core, any cluster, or variable cards
  const knownCards = new Set<string>();
  for (const core of profile.coreCards) {
    knownCards.add(core.name);
  }
  for (const cluster of profile.clusters) {
    for (const card of cluster.cards) {
      knownCards.add(card.name);
    }
  }
  for (const vc of profile.variableCards) {
    knownCards.add(vc.name);
  }

  const unusualCards: UnusualCardItem[] = [];
  for (const [name] of userCards) {
    if (!knownCards.has(name)) {
      // Check if it's a basic energy (skip those)
      if (name.includes("Energy") && name.includes("Basic")) continue;

      unusualCards.push({
        name,
        note: "Not commonly seen in this archetype — tech choice or potential cut",
      });
    }
  }

  return {
    archetype: profile.archetype,
    clusterAnalysis,
    coreMissing,
    unusualCards,
  };
}
