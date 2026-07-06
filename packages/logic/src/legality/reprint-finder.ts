/**
 * Reprint Finder
 *
 * Finds all printings of a card by name and reports which are Standard-legal.
 * Used by the Content Auditor to determine if a rotated card has a legal alternative.
 */

import { Effect } from "effect";

import type { ReprintInfo } from "./types.js";

import { CardRepository, type RepositoryError } from "../card-registry/repository.js";

/**
 * Find all prints of a card by name and report their Standard legality.
 *
 * @returns Array of ReprintInfo sorted by set release date (newest first)
 */
export function findReprints(
  cardName: string,
): Effect.Effect<readonly ReprintInfo[], RepositoryError, CardRepository> {
  return Effect.gen(function* () {
    const repo = yield* CardRepository;
    const allPrints = yield* repo.getCardsByName(cardName);

    return allPrints.map((card): ReprintInfo => ({
      isStandardLegal: card.legality.standard,
      ref: card.ref,
      setName: card.set.name,
    }));
  });
}
