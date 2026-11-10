/**
 * TCGdex ids that no longer exist upstream.
 *
 * TCGdex renames sets by changing the id it serves (`swsh12.5tg` →
 * `swsh12tg`). Because `sets` and `cards` are keyed by that id (ADR 0009), a
 * rename leaves stale documents whose Live code collides with the replacement
 * under no parent-prefix relationship. This list is the human-verified record
 * of those retirements:
 *
 * - the catalog (`buildSetCatalog`) and the card normalizer skip these ids, so
 *   a re-ingest from `raw_items` cannot resurrect the collision;
 * - `pnpm ops prune-retired-sets` deletes their Firestore documents.
 *
 * Adding an id here is a deliberate act: confirm the replacement on
 * `https://api.tcgdex.net/v2/en/sets/<replacement>` shares the same
 * `abbreviation.official` (Live code) before pruning.
 */
export const RETIRED_SET_IDS: readonly string[] = [
  // Renamed 2026-10-02; replacements are swsh9tg / swsh10tg / swsh11tg / swsh12tg.
  "swsh9.5tg",
  "swsh10.5tg",
  "swsh11.5tg",
  "swsh12.5tg",
];

const RETIRED = new Set(RETIRED_SET_IDS);

/** True when a tcgdex set id has been retired upstream. */
export function isRetiredSetId(tcgdexId: string): boolean {
  return RETIRED.has(tcgdexId);
}
