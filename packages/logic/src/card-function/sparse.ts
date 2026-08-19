const STOP = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
  "has", "have", "in", "is", "it", "its", "of", "on", "or", "that", "the",
  "this", "to", "was", "with", "you", "your", "s",
]);

/** Lowercased alphanumeric tokenization with stop-word removal (mirrors the normalizer). */
export function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0 && !STOP.has(t));
}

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
