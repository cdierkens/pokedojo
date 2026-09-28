import type { FacetKey } from "./precedence.js";
import type { FacetSpec, NumericRange } from "./types.js";

/**
 * Absorbed words — the language a query spent to become a hard filter.
 *
 * When the parser turns "water pokemon that draw" into `type=water` +
 * `category=pokemon`, those words have been *spent*: they are now enforced as
 * filters, and leaving them in the embedded text applies the same constraint a
 * second time through dense retrieval. A user who then drops the filter is still
 * water-locked, invisibly.
 *
 * So strip them. Two operations:
 *   - `stripFacetWords` removes one facet's words — this is what a chip's × does
 *     when the chip came from the query, because the only honest way to revoke
 *     a query's assertion is to edit the query.
 *   - `stripAbsorbedFacets` removes every asserted facet's words — this is what
 *     `freeTextForVector` should have been all along.
 *
 * Function verbs are never stripped. They are the ranking signal, not a filter,
 * and a facet-only search has no other text to embed.
 */
import { energyTypeWords } from "./energy-type.js";
import { FACET_KEYS, isFacetRange } from "./precedence.js";

const CATEGORY_WORDS: Readonly<Record<string, readonly string[]>> = {
  energy: ["energies", "energy"],
  pokemon: ["pokémon", "pokemon"],
  trainer: ["stadiums", "stadium", "trainers", "trainer", "supporters", "supporter", "tools", "tool", "items", "item"],
};

const STAGE_WORDS: Readonly<Record<string, readonly string[]>> = {
  basic: ["basic"],
  stage1: ["stage 1", "stage1"],
  stage2: ["stage 2", "stage2"],
};

/** The unit that follows a numeric bound, so "300 HP" goes as one phrase. */
const RANGE_UNITS: Readonly<Partial<Record<FacetKey, string>>> = {
  attackCostCount: "(?:energy|cost)",
  hp: "hp",
  retreat: "retreat",
};

const ENERGY_KEYS: readonly FacetKey[] = ["attackEnergy", "resistance", "type", "weakness"];

/**
 * The words a single facet value could have been read from. Empty for facets
 * the query never spells out — `setId`, `rarity` and `mechanic` are named by
 * identifiers no one types, and "ex" is far more often part of a target phrase
 * ("heal a big ex") than a suffix filter.
 */
export function facetWords(key: FacetKey, value: string): readonly string[] {
  if (ENERGY_KEYS.includes(key)) return energyTypeWords(value);
  if (key === "category") return CATEGORY_WORDS[value] ?? [];
  if (key === "stage") return STAGE_WORDS[value] ?? [];
  if (key === "energyType") return [value];
  if (key === "hp" || key === "retreat" || key === "attackCostCount") return bounds(value);
  return [];
}

export function rangeText(range: NumericRange): string {
  return `${range.min ?? ""}-${range.max ?? ""}`;
}

/** Remove every word behind every asserted facet. */
export function stripAbsorbedFacets(query: string, spec: FacetSpec): string {
  let out = query;
  for (const key of FACET_KEYS) {
    const value = spec[key];
    if (value === undefined) continue;
    if (value instanceof Set) {
      for (const member of value) out = stripFacetWords(out, key, member);
      continue;
    }
    if (isFacetRange(value)) {
      out = removeBounds(out, key, rangeText(value));
      continue;
    }
    out = stripFacetWords(out, key, String(value));
  }
  return collapse(out);
}

/** Remove the words behind one facet value. */
export function stripFacetWords(query: string, key: FacetKey, value: string): string {
  if (key === "hp" || key === "retreat" || key === "attackCostCount") {
    return removeBounds(query, key, value);
  }
  let out = query;
  for (const word of facetWords(key, value)) {
    out = out.replace(wordPattern(key, word), " ");
  }
  return collapse(out);
}

function bounds(value: string): readonly string[] {
  return value.split("-").filter((part) => part !== "");
}

function collapse(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

function removeBounds(query: string, key: FacetKey, value: string): string {
  const unit = RANGE_UNITS[key];
  let out = query;
  for (const bound of bounds(value)) {
    const suffix = unit === undefined ? "" : `(?:\\s*${unit})?`;
    out = out.replace(new RegExp(`\\b${bound}\\b${suffix}`, "giu"), " ");
  }
  return collapse(out);
}

/**
 * A trainer word immediately before "lock" names a lock *target*, not a card
 * kind — the same guard `extractExplicitCategory` applies, so "item lock" keeps
 * its "item".
 */
function wordPattern(key: FacetKey, word: string): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/ /gu, "\\s+");
  const guard = key === "category" && CATEGORY_WORDS.trainer?.includes(word) === true ? "(?!\\s*lock\\b)" : "";
  return new RegExp(`\\b${escaped}\\b${guard}`, "giu");
}
