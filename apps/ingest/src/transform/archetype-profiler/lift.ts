/**
 * Co-occurrence lift computation.
 *
 * Lift measures how much more likely two cards appear together than expected
 * by chance: lift(A,B) = P(A∩B) / (P(A) × P(B))
 *
 * A lift > 2.0 indicates strong co-occurrence — the cards form a functional unit.
 */
import type { WeightedDecklistItem } from "./types.js";

/** A pair of cards with their computed lift value */
export interface LiftPair {
  readonly cardA: string;
  readonly cardB: string;
  readonly lift: number;
}

/**
 * Compute co-occurrence lift for all pairs of variable cards within an archetype.
 *
 * Variable cards = those appearing in 15-85% of weighted lists (not core, not ultra-rare).
 * Uses weighted inclusion rates for probability computation.
 */
export function computeLiftPairs(
  items: readonly WeightedDecklistItem[],
  variableCards: readonly string[],
  liftThreshold: number,
): readonly LiftPair[] {
  if (variableCards.length < 2 || items.length === 0) return [];

  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight === 0) return [];

  // Compute P(card) for each variable card (weighted inclusion)
  const cardWeights = new Map<string, number>();
  for (const card of variableCards) {
    let weightSum = 0;
    for (const item of items) {
      if (item.cards.some((c) => c.name === card)) {
        weightSum += item.weight;
      }
    }
    cardWeights.set(card, weightSum / totalWeight);
  }

  // Compute P(A∩B) for each pair and derive lift
  const pairs: LiftPair[] = [];

  for (let i = 0; i < variableCards.length; i++) {
    for (let j = i + 1; j < variableCards.length; j++) {
      const cardA = variableCards[i];
      const cardB = variableCards[j];
      const pA = cardWeights.get(cardA) ?? 0;
      const pB = cardWeights.get(cardB) ?? 0;

      if (pA === 0 || pB === 0) continue;

      // P(A∩B) = weighted fraction of lists containing both
      let jointWeight = 0;
      for (const item of items) {
        const hasA = item.cards.some((c) => c.name === cardA);
        const hasB = item.cards.some((c) => c.name === cardB);
        if (hasA && hasB) {
          jointWeight += item.weight;
        }
      }
      const pAB = jointWeight / totalWeight;
      const lift = pAB / (pA * pB);

      if (lift >= liftThreshold) {
        pairs.push({ cardA, cardB, lift });
      }
    }
  }

  return pairs;
}

/**
 * Identify core cards — those appearing in >= coreThreshold of weighted lists.
 */
export function identifyCoreCards(
  items: readonly WeightedDecklistItem[],
  coreThreshold: number,
): readonly { avgCopies: number; category: "energy" | "pokemon" | "trainer"; name: string; weightedInclusion: number }[] {
  if (items.length === 0) return [];

  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight === 0) return [];

  // Track weighted inclusion and copy counts per card
  const cardStats = new Map<string, {
    category: "energy" | "pokemon" | "trainer";
    totalCopies: number;
    totalWeight: number;
    weightedCopies: number;
  }>();

  for (const item of items) {
    for (const card of item.cards) {
      const existing = cardStats.get(card.name) ?? {
        category: card.category,
        totalCopies: 0,
        totalWeight: 0,
        weightedCopies: 0,
      };
      existing.totalWeight += item.weight;
      existing.totalCopies += 1;
      existing.weightedCopies += card.count * item.weight;
      cardStats.set(card.name, existing);
    }
  }

  const coreCards: { avgCopies: number; category: "energy" | "pokemon" | "trainer"; name: string; weightedInclusion: number }[] = [];

  for (const [name, stats] of cardStats) {
    const inclusion = stats.totalWeight / totalWeight;
    if (inclusion >= coreThreshold) {
      coreCards.push({
        avgCopies: stats.weightedCopies / stats.totalWeight,
        category: stats.category,
        name,
        weightedInclusion: inclusion,
      });
    }
  }

  return coreCards.sort((a, b) => b.weightedInclusion - a.weightedInclusion);
}

/**
 * Identify variable cards — those appearing in between `minInclusion` and `maxInclusion`
 * of weighted lists. Core cards (>90%) and ultra-rare cards (<15%) are excluded.
 */
export function identifyVariableCards(
  items: readonly WeightedDecklistItem[],
  coreThreshold: number,
  minInclusion = 0.15,
  maxInclusion = 0.85,
): readonly string[] {
  if (items.length === 0) return [];

  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight === 0) return [];

  // Compute weighted inclusion for each card
  const cardWeights = new Map<string, number>();
  for (const item of items) {
    for (const card of item.cards) {
      const current = cardWeights.get(card.name) ?? 0;
      cardWeights.set(card.name, current + item.weight);
    }
  }

  const variableCards: string[] = [];
  for (const [name, weightSum] of cardWeights) {
    const inclusion = weightSum / totalWeight;
    if (inclusion >= minInclusion && inclusion <= maxInclusion && inclusion < coreThreshold) {
      variableCards.push(name);
    }
  }

  return variableCards.sort();
}
