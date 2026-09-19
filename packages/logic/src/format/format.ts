/**
 * Format — the top-level legality dimension. Every pool, index, and legality
 * check is parameterized by format; never compare regulation marks at call
 * sites. Only `standard` has a populated pool today.
 */
import { Data } from "effect";

export const FORMATS = ["standard", "expanded", "glc"] as const;
export type Format = (typeof FORMATS)[number];

/** The regulation mark at which Standard legality begins (H-on). */
export const STANDARD_REG_MARK = "H";

export interface FormatRules {
  /** Card names banned in this format. Empty for Standard. */
  readonly bannedNames: ReadonlySet<string>;
  readonly format: Format;
  /** Inclusive lowest legal regulation mark; null = no mark requirement. */
  readonly regMarkMin: null | string;
}

export const FORMAT_RULES: Readonly<Record<Format, FormatRules>> = {
  expanded: { bannedNames: new Set(), format: "expanded", regMarkMin: null },
  glc: { bannedNames: new Set(), format: "glc", regMarkMin: null },
  standard: { bannedNames: new Set(), format: "standard", regMarkMin: STANDARD_REG_MARK },
};

/** Formats whose card pool is populated (classified + embedded). */
export const POPULATED_FORMATS: ReadonlySet<Format> = new Set<Format>(["standard"]);

export interface LegalityCardInput {
  readonly name: string;
  readonly regulationMark: null | string;
}

export class FormatNotPopulatedError extends Data.TaggedError("FormatNotPopulatedError")<{
  readonly format: Format;
}> {}

/** Card-level legality only. Deck-level rules (singleton, one type) live in deck tooling. */
export function isLegalPrinting(card: LegalityCardInput, format: Format): boolean {
  const rules = FORMAT_RULES[format];
  if (rules.bannedNames.has(card.name)) return false;
  if (rules.regMarkMin === null) return true;
  if (card.regulationMark === null) return false;
  return card.regulationMark >= rules.regMarkMin;
}

/** Name-based legality: any legal printing of a name makes every printing of it legal. */
export function legalNamesFor(cards: readonly LegalityCardInput[], format: Format): ReadonlySet<string> {
  const names = new Set<string>();
  for (const card of cards) {
    if (isLegalPrinting(card, format)) names.add(card.name);
  }
  return names;
}
