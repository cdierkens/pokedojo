/**
 * Deterministic extraction of an explicitly-named card category from free text.
 *
 * The LLM parser is asked to infer `category`, but it's flaky about simple
 * keywords like "pokemon". A user who types "pokemon card draw" has
 * unambiguously named the card kind, so we extract it deterministically
 * (rather than rely on the LLM) and strip it from the free-text search term.
 */

export type ExplicitCategory = "pokemon" | "trainer";

const CATEGORY_MARKERS: readonly { category: ExplicitCategory; source: string }[] = [
  { category: "pokemon", source: "pok[eé]mon" },
  { category: "trainer", source: "(?:trainer|supporter|item|tool|stadium)s?" },
];

/** Detect an explicitly-named card category in free text (e.g. "pokemon card draw" → "pokemon"). */
export function extractExplicitCategory(text: string): ExplicitCategory | undefined {
  for (const { category, source } of CATEGORY_MARKERS) {
    const match = toWordBoundaryPattern(source, "i").exec(text);
    if (match === null) continue;
    // "item lock" / "tool lock" / "supporter lock" name a lock *target*, not a
    // card kind — don't misread the target word as a trainer sub-type.
    if (category === "trainer" && isFollowedByLock(text, match.index + match[0].length)) continue;
    return category;
  }
  return undefined;
}

/**
 * Normalize a category value into the canonical union. The LLM sometimes emits
 * a trainer sub-kind ("supporter", "item", …) or the accented "pokémon", so map
 * those to the canonical `pokemon`/`trainer`/`energy`.
 */
export function normalizeCategory(
  raw: null | string | undefined,
): "energy" | "pokemon" | "trainer" | undefined {
  if (raw === null || raw === undefined) return undefined;
  const value = raw.toLowerCase().trim();
  if (value === "pokemon" || value === "pokémon") return "pokemon";
  if (value === "trainer" || value === "supporter" || value === "item" || value === "tool" || value === "stadium") {
    return "trainer";
  }
  if (value === "energy") return "energy";
  return undefined;
}

/** Remove an explicitly-named category's words from free text so they don't pollute semantic search. */
export function stripCategoryWords(text: string, category: ExplicitCategory): string {
  const marker = CATEGORY_MARKERS.find((m) => m.category === category);
  if (!marker) return text;
  return text
    .replace(toWordBoundaryPattern(marker.source, "gi"), " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isFollowedByLock(text: string, index: number): boolean {
  return /^\s*lock\b/i.test(text.slice(index));
}

function toWordBoundaryPattern(source: string, flags: string): RegExp {
  return new RegExp(`\\b${source}\\b`, flags);
}
