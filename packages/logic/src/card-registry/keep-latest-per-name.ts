/**
 * Dedupe card printings to one entry per name, preferring the highest
 * regulation mark (ties broken by set name). Preserves first-seen order.
 *
 * Shared by the card-function search (post-ranking dedupe) and the CLI card
 * lookup (`pnpm ops cards`).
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
