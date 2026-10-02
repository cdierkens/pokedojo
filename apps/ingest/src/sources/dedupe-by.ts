/**
 * De-duplication helpers for scraper output.
 *
 * `dedupeUnits` in `@pokedojo/ingest-framework` de-duplicates whole work units
 * by `unit.id`. After tournament-level batching (ADR 0010) a single unit's
 * `players` array carries many items, so the same guard is needed one level
 * down — otherwise each duplicate costs a fetch and a row build, and the write
 * layer has to collapse them again.
 */

/**
 * Drop entries sharing a derived key, keeping the first occurrence and
 * preserving order.
 *
 * First-wins is deliberate: entries arrive in standings order, so the first
 * occurrence is deterministic and stable across re-scrapes. The write-layer
 * dedupe in `bigquery/merge-batch.ts` is last-wins and acts as the backstop for
 * re-crawls, where the later row genuinely is the fresher one.
 */
export function dedupeBy<T>(entries: readonly T[], keyOf: (entry: T) => string): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const entry of entries) {
    const key = keyOf(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(entry);
  }
  return result;
}
