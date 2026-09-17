/**
 * Which set a TCG Live code addresses when TCGdex gives several sets the same
 * `abbreviation.official`. Companion collections are named as children of
 * their parent (`30th-c` under `30th`, `cel25cc` under `cel25`), so the unique
 * candidate whose tcgdexId prefixes every other candidate is the addressable
 * set. `cardCount` is not a signal: promo sets report 0 and are addressable.
 *
 * Effect-free so render-path lookups can import it.
 */

export type LiveAddressableIndex<T> =
  | { readonly _tag: "ambiguous"; readonly liveCode: string; readonly tcgdexIds: readonly string[] }
  | { readonly _tag: "resolved"; readonly byLiveCode: ReadonlyMap<string, T> };

export type LiveAddressableResolution<T> =
  | { readonly _tag: "ambiguous"; readonly tcgdexIds: readonly string[] }
  | { readonly _tag: "none" }
  | { readonly _tag: "resolved"; readonly set: T };

export interface LiveCodedSet {
  readonly liveCode: string;
  readonly tcgdexId: string;
}

/** Index every set by live code, or report the first live code with no unique parent. */
export function liveAddressableSets<T extends LiveCodedSet>(sets: readonly T[]): LiveAddressableIndex<T> {
  const grouped = new Map<string, T[]>();
  for (const set of sets) {
    const group = grouped.get(set.liveCode) ?? [];
    group.push(set);
    grouped.set(set.liveCode, group);
  }

  const byLiveCode = new Map<string, T>();
  for (const [liveCode, candidates] of grouped) {
    const resolution = resolveLiveAddressableSet(candidates);
    if (resolution._tag === "ambiguous") {
      return { _tag: "ambiguous", liveCode, tcgdexIds: resolution.tcgdexIds };
    }
    if (resolution._tag === "resolved") byLiveCode.set(liveCode, resolution.set);
  }
  return { _tag: "resolved", byLiveCode };
}

/** Resolve the addressable set among candidates that share one live code. */
export function resolveLiveAddressableSet<T extends { readonly tcgdexId: string }>(
  candidates: readonly T[],
): LiveAddressableResolution<T> {
  if (candidates.length === 0) return { _tag: "none" };
  if (candidates.length === 1) return { _tag: "resolved", set: candidates[0] };

  const parents = candidates.filter((candidate) =>
    candidate.tcgdexId !== ""
    && candidates.every(
      (other) => other === candidate || (other.tcgdexId !== candidate.tcgdexId && other.tcgdexId.startsWith(candidate.tcgdexId)),
    ),
  );
  if (parents.length === 1) return { _tag: "resolved", set: parents[0] };

  return { _tag: "ambiguous", tcgdexIds: candidates.map((c) => c.tcgdexId).sort() };
}
