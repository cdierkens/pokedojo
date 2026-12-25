import { normalizeCardSearchText } from "./normalize.js";

export const CARD_NAME_SUGGESTION_MIN_CHARS = 2;
export const CARD_NAME_SUGGESTION_LIMIT = 8;

/** Compact deduped display names sorted by normalized name. */
export function buildCardNameIndex(cards: readonly { readonly name: string }[]): readonly string[] {
  const byNormalized = new Map<string, string>();
  for (const card of cards) {
    const display = card.name.trim();
    if (display === "") continue;
    const key = normalizeCardSearchText(display);
    if (key === "" || byNormalized.has(key)) continue;
    byNormalized.set(key, display);
  }
  return [...byNormalized.entries()]
    .sort(([leftKey, leftDisplay], [rightKey, rightDisplay]) => {
      const byKey = leftKey.localeCompare(rightKey);
      return byKey !== 0 ? byKey : leftDisplay.localeCompare(rightDisplay);
    })
    .map(([, display]) => display);
}

/** Prefix-first, then alphabetical normalized substring suggestions. */
export function suggestCardNames(
  names: readonly string[],
  query: string,
  limit = CARD_NAME_SUGGESTION_LIMIT,
): readonly string[] {
  const normalizedQuery = normalizeCardSearchText(query);
  if (normalizedQuery.length < CARD_NAME_SUGGESTION_MIN_CHARS) return [];
  const seen = new Set<string>();
  const matches: { readonly display: string; readonly normalized: string; readonly rank: number }[] = [];
  for (const name of names) {
    const display = name.trim();
    if (display === "") continue;
    const normalized = normalizeCardSearchText(display);
    const index = normalized.indexOf(normalizedQuery);
    if (index === -1) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    matches.push({ display, normalized, rank: index === 0 ? 0 : 1 });
  }
  matches.sort((left, right) => {
    const byRank = left.rank - right.rank;
    if (byRank !== 0) return byRank;
    const byName = left.normalized.localeCompare(right.normalized);
    return byName !== 0 ? byName : left.display.localeCompare(right.display);
  });
  return matches.slice(0, limit).map((match) => match.display);
}
