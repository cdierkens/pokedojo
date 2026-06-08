/**
 * Cluster formation — connected components in a lift graph.
 *
 * Cards connected transitively through high-lift pairs form functional clusters.
 * Uses union-find for efficient connected component detection.
 */
import { createHash } from "node:crypto";

import type { LiftPair } from "./lift.js";
import type { CardCluster, ClusterCard, WeightedDecklistItem } from "./types.js";

/**
 * Form clusters from lift pairs using connected components.
 *
 * Each connected component in the lift graph (cards as nodes, high-lift pairs as edges)
 * becomes a cluster. Isolated variable cards (no high-lift connections) are not clustered.
 */
export function formClusters(
  liftPairs: readonly LiftPair[],
  items: readonly WeightedDecklistItem[],
  archetype: string,
): readonly CardCluster[] {
  if (liftPairs.length === 0) return [];

  // Collect all cards that appear in at least one lift pair
  const allCards = new Set<string>();
  for (const pair of liftPairs) {
    allCards.add(pair.cardA);
    allCards.add(pair.cardB);
  }

  // Union-Find
  const parent = new Map<string, string>();
  const rank = new Map<string, number>();

  for (const card of allCards) {
    parent.set(card, card);
    rank.set(card, 0);
  }

  function find(x: string): string {
    let root = x;
    while (parent.get(root) !== root) {
      root = parent.get(root) ?? root;
    }
    // Path compression
    let current = x;
    while (current !== root) {
      const next = parent.get(current) ?? root;
      parent.set(current, root);
      current = next;
    }
    return root;
  }

  function union(a: string, b: string): void {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) return;
    const rankA = rank.get(rootA) ?? 0;
    const rankB = rank.get(rootB) ?? 0;
    if (rankA < rankB) {
      parent.set(rootA, rootB);
    } else if (rankA > rankB) {
      parent.set(rootB, rootA);
    } else {
      parent.set(rootB, rootA);
      rank.set(rootA, rankA + 1);
    }
  }

  // Build connected components
  for (const pair of liftPairs) {
    union(pair.cardA, pair.cardB);
  }

  // Group cards by component
  const components = new Map<string, string[]>();
  for (const card of allCards) {
    const root = find(card);
    const existing = components.get(root) ?? [];
    existing.push(card);
    components.set(root, existing);
  }

  // Compute cluster stats
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  const clusters: CardCluster[] = [];

  for (const [, members] of components) {
    if (members.length < 2) continue; // Skip singletons

    const clusterCards: ClusterCard[] = members.map((name) => {
      let inclusionWeight = 0;
      let copiesWeightedSum = 0;
      let category: "energy" | "pokemon" | "trainer" = "trainer";

      for (const item of items) {
        const card = item.cards.find((c) => c.name === name);
        if (card) {
          inclusionWeight += item.weight;
          copiesWeightedSum += card.count * item.weight;
          category = card.category;
        }
      }

      return {
        avgCopies: inclusionWeight > 0 ? copiesWeightedSum / inclusionWeight : 0,
        category,
        name,
        weightedInclusion: totalWeight > 0 ? inclusionWeight / totalWeight : 0,
      };
    }).sort((a, b) => b.weightedInclusion - a.weightedInclusion);

    const avgInclusion = clusterCards.reduce((sum, c) => sum + c.weightedInclusion, 0) / clusterCards.length;

    // Deterministic cluster ID from sorted card names + archetype
    const sortedNames = [...members].sort().join("|");
    const id = createHash("sha256").update(`${archetype}:${sortedNames}`).digest("hex").slice(0, 12);

    clusters.push({ avgInclusion, cards: clusterCards, id });
  }

  return clusters.sort((a, b) => b.avgInclusion - a.avgInclusion);
}
