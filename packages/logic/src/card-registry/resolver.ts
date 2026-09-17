/**
 * Card Resolver Service
 *
 * Resolves a CardReference into a fully hydrated ResolvedCard
 * using the CardRepository.
 */

import { Effect } from "effect";

import type { RepositoryError } from "./repository.js";
import type { AmbiguousLiveCodeError, CardNotFoundError, CardReference, ResolvedCard } from "./types.js";

import { CardRepository } from "./repository.js";

/**
 * Resolve a card reference to its full data.
 *
 * @example
 * ```ts
 * const card = yield* resolve({ setCode: "SSP", collectorNumber: "76" });
 * // { name: "Latias ex", legality: { standard: true, ... }, ... }
 * ```
 */
export function resolve(
  ref: CardReference,
): Effect.Effect<ResolvedCard, AmbiguousLiveCodeError | CardNotFoundError | RepositoryError, CardRepository> {
  return Effect.gen(function* () {
    const repo = yield* CardRepository;
    return yield* repo.getCard(ref);
  });
}

/**
 * Resolve multiple card references in parallel.
 * Returns all results; fails on first error.
 */
export function resolveAll(
  refs: readonly CardReference[],
): Effect.Effect<readonly ResolvedCard[], AmbiguousLiveCodeError | CardNotFoundError | RepositoryError, CardRepository> {
  return Effect.all(refs.map(resolve), { concurrency: "unbounded" });
}
