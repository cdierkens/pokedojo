/**
 * Pure card-mention extraction.
 *
 * Given free-form text (a kata explanation, a newsletter draft, etc.) and a
 * corpus of canonical card names, return the set of card names mentioned in
 * the text.
 *
 * Rules:
 * - Case-insensitive match on the haystack, canonical casing in the output.
 * - Word-boundary aware: "Manaphy" does not match "Manaphysical".
 * - Longest-match wins: "Dragapult ex" beats "Dragapult".
 * - Deduped, sorted alphabetically for stable output.
 */
export function extractCardMentions(
  text: string,
  knownCardNames: readonly string[],
): readonly string[] {
  if (text.length === 0 || knownCardNames.length === 0) return [];

  // Sort by length desc so longer names get first crack at the haystack —
  // once we match "Dragapult ex" we mask that span so "Dragapult" can't
  // double-count on the same characters.
  const sortedByLength = [...knownCardNames].sort((a, b) => b.length - a.length);

  const lowered = text.toLowerCase();
  // Boolean mask of characters already consumed by a longer match.
  const consumed = new Array<boolean>(text.length).fill(false);

  const hits = new Set<string>();

  for (const name of sortedByLength) {
    if (name.length === 0) continue;
    const needle = name.toLowerCase();
    let searchFrom = 0;

    while (searchFrom <= lowered.length - needle.length) {
      const idx = lowered.indexOf(needle, searchFrom);
      if (idx === -1) break;
      const end = idx + needle.length;

      if (isWordBoundary(text, idx, end) && !anyConsumed(consumed, idx, end)) {
        hits.add(name);
        for (let i = idx; i < end; i++) consumed[i] = true;
      }
      searchFrom = idx + 1;
    }
  }

  return Array.from(hits).sort();
}

function anyConsumed(consumed: readonly boolean[], start: number, end: number): boolean {
  for (let i = start; i < end; i++) if (consumed[i]) return true;
  return false;
}

function isWordBoundary(text: string, start: number, end: number): boolean {
  const before = start === 0 ? "" : text[start - 1];
  const after = end >= text.length ? "" : text[end];
  return !isWordChar(before) && !isWordChar(after);
}

function isWordChar(ch: string | undefined): boolean {
  if (ch === undefined || ch === "") return false;
  return /[A-Za-z0-9]/.test(ch);
}
