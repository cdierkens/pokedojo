import { Schema as S } from "effect";

/** Every ruleset PokeDojo knows about today. Open ids are also allowed. */
export const KNOWN_RULESET_IDS = ["standard", "expanded", "glc", "unlimited"] as const;

export type KnownRulesetId = (typeof KNOWN_RULESET_IDS)[number];

/** Canonical display labels for known rulesets. */
export const KNOWN_RULESET_LABELS: Readonly<Record<KnownRulesetId, string>> = {
  expanded: "Expanded",
  glc: "GLC",
  standard: "Standard",
  unlimited: "Unlimited",
};

const KNOWN_RULESET_ID_SET: ReadonlySet<string> = new Set(KNOWN_RULESET_IDS);

export const isKnownRulesetId = (id: string): id is KnownRulesetId =>
  KNOWN_RULESET_ID_SET.has(id.toLowerCase());

/** A ruleset id is either a known id or a player-defined open id. */
export type RulesetId = string;

/**
 * A ruleset reference carries the id plus an optional display label.
 * Known ids always resolve to their canonical label; open ids keep the
 * sender's label and are never treated as known.
 */
export interface RulesetRef {
  readonly id: RulesetId;
  readonly label: null | string;
}

/**
 * The format selection after a ruleset change:
 * Standard → current window; known non-Standard → null; open → preserve.
 *
 * Lives here so the browser can share the rule without importing the logic
 * barrel, which carries the decklist-tools catalog.
 */
export function resetFormatOnRulesetChange(
  _previousRulesetId: string,
  nextRulesetId: string,
  currentFormat: null | string,
  currentWindow: null | string,
): null | string {
  const next = nextRulesetId.trim().toLowerCase();
  if (isKnownRulesetId(next)) return next === "standard" ? currentWindow : null;
  return currentFormat;
}

const TrimmedNonEmptyString = S.Trim.pipe(S.minLength(1));

const RulesetRefEncodedSchema = S.Struct({
  id: TrimmedNonEmptyString,
  label: S.optional(S.NullOr(S.String)).pipe(S.withDecodingDefault(() => null)),
});

const canonicalizeRulesetRef = (ref: {
  readonly id: string;
  readonly label: null | string;
}): { readonly id: string; readonly label: null | string } => {
  const knownId = ref.id.toLowerCase();
  if (isKnownRulesetId(knownId)) {
    return { id: knownId, label: KNOWN_RULESET_LABELS[knownId] };
  }

  // Open ids preserve their casing here; the deck metadata write path in
  // `@pokedojo/logic` lowercases and validates them.
  const label = ref.label?.trim();
  return { id: ref.id, label: label === undefined || label === "" ? null : label };
};

export const RulesetRefSchema = RulesetRefEncodedSchema.pipe(
  S.transform(RulesetRefEncodedSchema, {
    decode: canonicalizeRulesetRef,
    encode: (_encoded, ref) => ref,
    strict: true,
  }),
);
