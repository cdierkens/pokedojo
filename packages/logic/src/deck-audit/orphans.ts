/**
 * Orphan Detector — finds cards missing their cluster partners.
 *
 * Uses the cluster engine's data (which cards co-occur in winning decks)
 * to detect when a card is present but its key partners are missing.
 * No hardcoded card knowledge — all relationships come from cluster data.
 */
import type { LabeledCluster, OrphanWarning } from "./types.js";

/** Minimum weighted inclusion for a cluster card to be considered a key partner */
const KEY_PARTNER_THRESHOLD = 0.7;

/** Minimum presence ratio in a cluster to trigger orphan check (at least 1 card present) */
const PARTIAL_PRESENCE_MIN = 1;

/**
 * Detect orphan cards — cards that belong to a cluster package
 * but are missing key partners from that same cluster.
 */
export function detectOrphans(
  deckCards: ReadonlyMap<string, number>,
  clusters: readonly LabeledCluster[],
): readonly OrphanWarning[] {
  const warnings: OrphanWarning[] = [];

  for (const cluster of clusters) {
    const keyCards = cluster.cards.filter(
      (c) => c.weightedInclusion >= KEY_PARTNER_THRESHOLD,
    );
    if (keyCards.length === 0) continue;

    const presentKeys = keyCards.filter((c) => deckCards.has(c.name));
    const missingKeys = keyCards.filter((c) => !deckCards.has(c.name));

    // Only flag orphan if SOME cards are present but key partners are missing
    if (
      presentKeys.length >= PARTIAL_PRESENCE_MIN &&
      missingKeys.length > 0
    ) {
      const presentNames = presentKeys.map((c) => c.name);
      const missingNames = missingKeys.map((c) => c.name);
      const clusterRole = cluster.role ?? "synergy package";

      for (const present of presentNames) {
        warnings.push({
          card: present,
          issue: `Part of a ${clusterRole} cluster, but missing key partners: ${missingNames.join(", ")}`,
          suggestion: `These cards work best together. Consider adding the missing pieces or replacing ${present} if you're not running the full package.`,
        });
      }
    }
  }

  return warnings;
}

