/** Normalizes each raw whitespace token independently so punctuation within one token stays together. */
export function normalizeCardQueryTokens(text: string): readonly string[] {
  const trimmed = text.trim();
  if (trimmed === "") return [];
  return trimmed
    .split(/\s+/)
    .map(normalizeCardSearchText)
    .filter((token) => token !== "");
}

/** Folds case, diacritics, apostrophes, punctuation, and whitespace for card search. */
export function normalizeCardSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
