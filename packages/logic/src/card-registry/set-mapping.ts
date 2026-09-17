/**
 * Set Mapping Service
 *
 * Maps between TCGdex set IDs and TCG Live set codes.
 * Uses the CardRepository to look up set information.
 */

import { Effect } from "effect";

import type { RepositoryError } from "./repository.js";
import type { AmbiguousLiveCodeError, SetInfo, SetNotFoundError } from "./types.js";

import { CardRepository } from "./repository.js";

/**
 * Resolve a TCG Live set code to full set info.
 *
 * @example
 * ```ts
 * const set = yield* fromLiveCode("SSP");
 * // { tcgdexId: "sv08", liveCode: "SSP", name: "Surging Sparks", ... }
 * ```
 */
export function fromLiveCode(
  liveCode: string,
): Effect.Effect<SetInfo, AmbiguousLiveCodeError | RepositoryError | SetNotFoundError, CardRepository> {
  return Effect.gen(function* () {
    const repo = yield* CardRepository;
    return yield* repo.getSetByLiveCode(liveCode);
  });
}

/**
 * Find the TCG Live code for a given TCGdex set ID.
 *
 * @example
 * ```ts
 * const set = yield* fromTcgdexId("sv08");
 * // { tcgdexId: "sv08", liveCode: "SSP", name: "Surging Sparks", ... }
 * ```
 */
export function fromTcgdexId(
  tcgdexId: string,
): Effect.Effect<SetInfo, RepositoryError | SetNotFoundError, CardRepository> {
  return Effect.gen(function* () {
    const repo = yield* CardRepository;
    const allSets = yield* repo.getAllSets();
    const found = allSets.find((s) => s.tcgdexId === tcgdexId);
    if (!found) {
      return yield* Effect.fail({
        _tag: "SetNotFoundError" as const,
        message: `No set found with TCGdex ID "${tcgdexId}"`,
        setCode: tcgdexId,
      });
    }
    return found;
  });
}
