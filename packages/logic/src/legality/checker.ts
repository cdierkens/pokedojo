/**
 * Legality Checker
 *
 * Pure function that determines the legality status of a resolved card.
 * No side effects — operates entirely on the data provided.
 */

import type { ResolvedCard } from "../card-registry/types.js";
import type { LegalityResult } from "./types.js";

/**
 * Check the legality of a resolved card in Standard and Expanded formats.
 *
 * This is a pure function that reads the legality data already present
 * on the ResolvedCard (populated from the card registry / TCGdex).
 */
export function checkLegality(card: ResolvedCard): LegalityResult {
  return {
    isExpandedLegal: card.legality.expanded,
    isStandardLegal: card.legality.standard,
    legality: card.legality,
    name: card.name,
    ref: card.ref,
  };
}
