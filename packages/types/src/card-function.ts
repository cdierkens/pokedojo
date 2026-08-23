import { Schema as S } from "effect";

/**
 * Card Function taxonomy — the 24-function vocabulary.
 *
 * The unit is a relation: function (verb) × target (object) × source (form)
 * × scope, plus a primary flag and strength.
 *
 * The verb list and Effect Schemas live here (the schema's `S.Literal` depends
 * on them). The per-verb definitions and the pure helpers that consume them
 * (`CARD_FUNCTION_DEFINITIONS`, `isSourceAllowedForVerb`, `renderTaxonomyPrompt`)
 * live in `@pokedojo/logic`.
 */

export const CARD_FUNCTION_VERBS = [
  "draw",
  "tutor",
  "deck-stack",
  "accel",
  "energy-transfer",
  "recover",
  "heal",
  "cleanse",
  "gust",
  "pivot",
  "bounce",
  "lock",
  "hand-disrupt",
  "energy-deny",
  "mill",
  "self-mill",
  "spread",
  "snipe",
  "boost",
  "copy",
  "condition",
  "protect",
  "prize",
  "ramp",
] as const;

export type CardFunctionVerb = (typeof CARD_FUNCTION_VERBS)[number];

export const FUNCTION_SOURCES = [
  "ability",
  "attack",
  "item",
  "supporter",
  "stadium",
  "tool",
  "pokemon",
  "energy",
] as const;

export type FunctionSource = (typeof FUNCTION_SOURCES)[number];

/** A single function relation on a card. */
export const CardFunctionEntrySchema = S.Struct({
  confidence: S.Number,
  function: S.Literal(...CARD_FUNCTION_VERBS),
  primary: S.Boolean,
  scope: S.NullOr(S.String),
  source: S.Literal(...FUNCTION_SOURCES),
  strength: S.Number,
  target: S.NullOr(S.String),
});

export type CardFunctionEntry = S.Schema.Type<typeof CardFunctionEntrySchema>;

/** A card's function classification, stored in the `card_functions` collection. */
export const CardFunctionsSchema = S.Struct({
  cardId: S.String,
  classifiedAt: S.String,
  classifiedBy: S.Literal("llm", "manual", "seed"),
  entries: S.Array(CardFunctionEntrySchema),
  functions: S.Array(S.String),
});

export type CardFunctions = S.Schema.Type<typeof CardFunctionsSchema>;

/** Confidence threshold below which a tag is flagged for human review. */
export const LOW_CONFIDENCE_THRESHOLD = 0.7;
