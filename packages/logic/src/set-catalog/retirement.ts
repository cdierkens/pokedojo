/**
 * Upstream retirement planning for the set catalogue.
 *
 * TCGdex occasionally renames a set's id (`swsh12.5tg` → `swsh12tg` for Silver
 * Tempest Trainer Gallery). The old id stops being served, but its Firestore
 * document and catalogue entry stay behind, so two ids claim one Live code and
 * ADR 0009's parent-prefix rule cannot resolve them. This module decides which
 * local sets no longer exist upstream and, when the evidence is unambiguous,
 * which upstream set replaced them. It is pure: the caller fetches upstream and
 * performs the deletions.
 */
import { Schema } from "effect";

/** One entry of `https://api.tcgdex.net/v2/en/sets`, narrowed to what we need. */
export const UpstreamSetSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
});

/** The catalogue-relevant identity of a Firestore `sets` document. */
export interface CatalogSetIdentity {
  /** Firestore document id (the key to delete). */
  readonly docId: string;
  readonly liveCode: string;
  readonly name: string;
  /** TCGdex id compared against the upstream set list. */
  readonly tcgdexId: string;
}

export interface RetiredSet {
  /** Firestore document id to delete. */
  readonly docId: string;
  readonly liveCode: string;
  readonly name: string;
  /** The tcgdex id that left upstream. */
  readonly setId: string;
  /** The single upstream set with the same name, or null when unverified. */
  readonly successorId: null | string;
}

export interface SetRetirementPlan {
  readonly retired: readonly RetiredSet[];
  /** Retired ids with no unique same-name successor — require `--force`. */
  readonly unverified: readonly RetiredSet[];
}

export type UpstreamSetIdentity = Schema.Schema.Type<typeof UpstreamSetSchema>;

/**
 * Split local sets into "still served upstream" and "retired", pairing each
 * retired set with the unique upstream set of the same name.
 */
export function planSetRetirement(
  local: readonly CatalogSetIdentity[],
  upstream: readonly UpstreamSetIdentity[],
): SetRetirementPlan {
  const upstreamIds = new Set(upstream.map((set) => set.id));

  const idsByName = new Map<string, string[]>();
  for (const set of upstream) {
    const key = normalizeName(set.name);
    idsByName.set(key, [...(idsByName.get(key) ?? []), set.id]);
  }

  const retired = local
    .filter((set) => !upstreamIds.has(set.tcgdexId))
    .map((set) => {
      const candidates = idsByName.get(normalizeName(set.name)) ?? [];
      return {
        docId: set.docId,
        liveCode: set.liveCode,
        name: set.name,
        setId: set.tcgdexId,
        successorId: candidates.length === 1 ? (candidates[0] ?? null) : null,
      };
    })
    .sort((a, b) => a.setId.localeCompare(b.setId, "en"));

  return { retired, unverified: retired.filter((set) => set.successorId === null) };
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}
