import { Data, Effect } from "effect";

import type { SetCatalogEntry } from "./types.js";

import { liveAddressableSets } from "./live-addressable.js";
import { isRetiredSetId } from "./retired-ids.js";

export interface SetCatalogDiff {
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
}

/** The Firestore-sourced fields of a catalog entry (everything but selfHosted). */
export type SetCatalogSource = Omit<SetCatalogEntry, "selfHosted">;

export class DuplicateLiveCodeError extends Data.TaggedError("DuplicateLiveCodeError")<{
  readonly liveCode: string;
  readonly tcgdexIds: readonly string[];
}> {
  override get message(): string {
    return `Live set code ${this.liveCode} has no unique parent set: ${this.tcgdexIds.join(", ")}`;
  }
}

/**
 * Join Firestore set docs with the self-hosted set ids into catalog entries, sorted by liveCode.
 *
 * Ids in `RETIRED_SET_IDS` are dropped before live codes are indexed: TCGdex
 * renames a set's id, the old Firestore doc keeps claiming the same Live code
 * with no prefix relationship to its replacement, and the duplicate would
 * otherwise trip `DuplicateLiveCodeError`. Only the committed allowlist is
 * dropped — a set that merely went missing from an upstream response still
 * collides loudly.
 */
export function buildSetCatalog(
  sets: readonly SetCatalogSource[],
  selfHostedSetIds: ReadonlySet<string>,
): Effect.Effect<readonly SetCatalogEntry[], DuplicateLiveCodeError> {
  return Effect.gen(function* () {
    // Mid-migration a set exists under both its live-code and tcgdexId key; they are one set.
    const uniqueSets = [...new Map(sets.map((set) => [set.tcgdexId, set])).values()]
      .filter((set) => !isRetiredSetId(set.tcgdexId));
    const index = liveAddressableSets(uniqueSets);
    if (index._tag === "ambiguous") {
      return yield* Effect.fail(new DuplicateLiveCodeError({ liveCode: index.liveCode, tcgdexIds: index.tcgdexIds }));
    }

    return uniqueSets
      .map((set) => ({
        cardCount: set.cardCount,
        era: set.era,
        liveCode: set.liveCode,
        name: set.name,
        paddingWidth: set.paddingWidth,
        releaseDate: set.releaseDate,
        selfHosted: selfHostedSetIds.has(set.tcgdexId),
        tcgdexId: set.tcgdexId,
      }))
      .sort((a, b) => a.liveCode.localeCompare(b.liveCode, "en"));
  });
}

/** tcgdexIds that differ between the committed catalog and a freshly built one. */
export function diffSetCatalog(
  committed: readonly SetCatalogEntry[],
  fresh: readonly SetCatalogEntry[],
): SetCatalogDiff {
  const before = new Map(committed.map((e) => [e.tcgdexId, JSON.stringify(e, Object.keys(e).sort())]));
  const after = new Map(fresh.map((e) => [e.tcgdexId, JSON.stringify(e, Object.keys(e).sort())]));
  const added: string[] = [];
  const changed: string[] = [];
  const removed: string[] = [];
  for (const [code, json] of after) {
    const prev = before.get(code);
    if (prev === undefined) added.push(code);
    else if (prev !== json) changed.push(code);
  }
  for (const code of before.keys()) {
    if (!after.has(code)) removed.push(code);
  }
  return { added: added.sort(), changed: changed.sort(), removed: removed.sort() };
}
