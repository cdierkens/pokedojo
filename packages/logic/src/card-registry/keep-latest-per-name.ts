/**
 * Dedupe card printings to one entry per name, preferring the highest
 * regulation mark (ties broken by set name). Preserves first-seen order.
 *
 * Shared by the card-function search (post-ranking dedupe) and the CLI card
 * lookup (`pnpm ops cards`).
 *
 * Note: regulation-mark ties break alphabetically by set name, not by release
 * date (card docs don't carry a release date). Same-mark printings of a name
 * are text-identical reprints in practice, so this is a harmless tie-break
 * rather than a chronology guarantee.
 */
export function keepLatestPerName<T extends { name: string; regulationMark: null | string; setName: string }>(
  items: readonly T[],
): T[] {
  const byName = new Map<string, T>();
  for (const item of items) {
    const existing = byName.get(item.name);
    if (existing === undefined) {
      byName.set(item.name, item);
      continue;
    }
    const a = item.regulationMark ?? "";
    const b = existing.regulationMark ?? "";
    if (a > b || (a === b && item.setName > existing.setName)) {
      byName.set(item.name, item);
    }
  }
  return Array.from(byName.values());
}
