/**
 * Ruleset — the top-level legality dimension. Every pool, index, and legality
 * check is parameterized by ruleset; never compare regulation marks at call
 * sites. Only `standard` has a populated pool today.
 */
import type { KnownRulesetId, RulesetRef } from "@pokedojo/types";

import {
  FormatWindowLabelSchema,
  isKnownRulesetId,
  KNOWN_RULESET_IDS,
  KNOWN_RULESET_LABELS,
} from "@pokedojo/types";
import { Data, Schema } from "effect";

export const RULESETS = KNOWN_RULESET_IDS;
export type Ruleset = KnownRulesetId;

/** The regulation mark at which Standard legality begins (H-on). */
export const STANDARD_REG_MARK = "H";

export interface RulesetRules {
  /** Card names banned in this ruleset. Empty for Standard. */
  readonly bannedNames: ReadonlySet<string>;
  /** Inclusive lowest legal regulation mark; null = no mark requirement. */
  readonly regMarkMin: null | string;
  readonly ruleset: Ruleset;
}

export const RULESET_RULES: Readonly<Record<Ruleset, RulesetRules>> = {
  expanded: { bannedNames: new Set(), regMarkMin: null, ruleset: "expanded" },
  glc: { bannedNames: new Set(), regMarkMin: null, ruleset: "glc" },
  standard: { bannedNames: new Set(), regMarkMin: STANDARD_REG_MARK, ruleset: "standard" },
  unlimited: { bannedNames: new Set(), regMarkMin: null, ruleset: "unlimited" },
};

/** Rulesets whose card pool is populated (classified + embedded). */
export const POPULATED_RULESETS: ReadonlySet<Ruleset> = new Set<Ruleset>(["standard"]);

export interface LegalityCardInput {
  readonly name: string;
  readonly regulationMark: null | string;
}

export interface RulesetRefInput {
  readonly id: string;
  readonly label?: null | string;
}

export class RulesetNotPopulatedError extends Data.TaggedError("RulesetNotPopulatedError")<{
  readonly ruleset: Ruleset;
}> {}

/** Shared with schema decoding so the known set has one owner. */
export const isKnownRuleset = isKnownRulesetId;

/** Card-level legality only. Deck-level rules (singleton, one type) live in deck tooling. */
export function isLegalPrinting(card: LegalityCardInput, ruleset: Ruleset): boolean {
  const rules = RULESET_RULES[ruleset];
  if (rules.bannedNames.has(card.name)) return false;
  if (rules.regMarkMin === null) return true;
  if (card.regulationMark === null) return false;
  return card.regulationMark >= rules.regMarkMin;
}

/** Name-based legality: any legal printing of a name makes every printing of it legal. */
export function legalNamesFor(cards: readonly LegalityCardInput[], ruleset: Ruleset): ReadonlySet<string> {
  const names = new Set<string>();
  for (const card of cards) {
    if (isLegalPrinting(card, ruleset)) names.add(card.name);
  }
  return names;
}

/**
 * Shape-only normalization. It trims, canonicalises known ids, and preserves
 * open ids/labels; it does not reject an empty id. The deck metadata write
 * path adds `InvalidRulesetError` validation.
 */
export function normalizeRulesetRef(input: RulesetRefInput): RulesetRef {
  const id = input.id.trim();
  const knownId = id.toLowerCase();
  if (isKnownRuleset(knownId)) return { id: knownId, label: KNOWN_RULESET_LABELS[knownId] };

  const label = input.label?.trim();
  return { id, label: label === undefined || label === "" ? null : label };
}

/** Known ids resolve canonically; open ids use their stored label or the id itself. */
export function rulesetLabel(ref: RulesetRef): string {
  const knownId = ref.id.toLowerCase();
  if (isKnownRuleset(knownId)) return KNOWN_RULESET_LABELS[knownId];

  const label = ref.label?.trim();
  return label === undefined || label === "" ? ref.id : label;
}

const isFormatWindowLabel = Schema.is(FormatWindowLabelSchema);

/**
 * Shape-check and uppercase a set-window label. This deliberately does not
 * validate set membership: an upstream label such as `PBL-1` may be real
 * before the bundled catalog knows about it.
 */
export function normalizeFormatLabel(input: string): null | string {
  const label = input.trim().toUpperCase();
  return isFormatWindowLabel(label) ? label : null;
}
