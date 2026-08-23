const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "do", "for", "from",
  "has", "have", "if", "in", "is", "it", "its", "not", "of", "on", "or",
  "so", "that", "the", "this", "to", "was", "with", "you", "your",
]);

/** Recall-oriented overlap: fraction of query tokens present in the card's tokens (0..1). */
export function sparseTokenScore(
  cardTokens: readonly string[],
  queryTokens: readonly string[],
): number {
  if (queryTokens.length === 0) return 0;
  const card = new Set(cardTokens);
  let hits = 0;
  for (const t of queryTokens) {
    if (card.has(t)) hits += 1;
  }
  return hits / queryTokens.length;
}

/**
 * Canonical tokenization shared with the ingest card-normalizer: lowercased
 * alphanumeric, stop-words removed, tokens shorter than 3 chars dropped. Must
 * stay in sync with the normalizer so query tokens align with `searchTokens`.
 */
export function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
}
