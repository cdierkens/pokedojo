import { Effect, ParseResult, Schema as S } from "effect";

import type { RulesetRef } from "./ruleset.js";

import { KNOWN_RULESET_LABELS, RulesetRefSchema } from "./ruleset.js";

/**
 * A saved Workshop deck identity. Decklist text lives on immutable
 * `DeckVersion` snapshots; this record tracks metadata and the active version.
 *
 * `ruleset` is the legality dimension. `format` is the advisory set window
 * (`BASE-LATEST`) or `null`; it is never a legality check.
 */
export const WINDOW_LABEL_PATTERN = /^[A-Z0-9]{2,3}-[A-Z0-9]+$/;

export const FormatWindowLabelSchema = S.String.pipe(S.pattern(WINDOW_LABEL_PATTERN));

/** The old `format` enum, kept only as an input to `DeckReadSchema`. */
export const LegacyDeckFormatSchema = S.Literal("standard", "expanded", "unlimited");

export const DeckSchema = S.Struct({
  archetype: S.NullOr(S.String),
  createdAt: S.Number,
  currentVersionId: S.String,
  format: S.NullOr(FormatWindowLabelSchema),
  id: S.String,
  name: S.String,
  notes: S.String,
  parentDeckId: S.NullOr(S.String),
  ruleset: RulesetRefSchema,
  updatedAt: S.Number,
});

export type Deck = S.Schema.Type<typeof DeckSchema>;
export type LegacyDeckFormat = S.Schema.Type<typeof LegacyDeckFormatSchema>;

const DeckReadEncodedSchema = S.Struct({
  archetype: S.NullOr(S.String),
  createdAt: S.Number,
  currentVersionId: S.String,
  format: S.optional(S.NullOr(S.String)),
  id: S.String,
  name: S.String,
  notes: S.String,
  parentDeckId: S.NullOr(S.String),
  ruleset: S.optional(RulesetRefSchema),
  updatedAt: S.Number,
});

const isLegacyDeckFormat = S.is(LegacyDeckFormatSchema);
const isWindowLabel = S.is(FormatWindowLabelSchema);

const legacyRuleset = (format: LegacyDeckFormat): RulesetRef => ({
  id: format,
  label: KNOWN_RULESET_LABELS[format],
});

/**
 * Read-side deck schema. Current documents decode unchanged. A pre-ruleset
 * document with `format: standard | expanded | unlimited` maps to its ruleset
 * and `format: null`. Ambiguous documents (both fields) and documents with
 * neither field fail instead of guessing. A current document must include
 * `format` (use `null` for not set); an absent field is malformed, not an
 * implicit null.
 */
export const DeckReadSchema = S.transformOrFail(DeckReadEncodedSchema, DeckSchema, {
  decode: (raw, _options, ast) => {
    const { format, ruleset, ...rest } = raw;

    if (ruleset !== undefined) {
      if (format === null) return Effect.succeed({ ...rest, format: null, ruleset });
      if (isLegacyDeckFormat(format)) {
        return Effect.fail(
          new ParseResult.Type(ast, raw, "Ambiguous deck: ruleset and legacy format are both present"),
        );
      }
      if (format === undefined || !isWindowLabel(format)) {
        return Effect.fail(
          new ParseResult.Type(ast, raw, "A deck with a ruleset needs format null or a BASE-LATEST label"),
        );
      }
      return Effect.succeed({ ...rest, format, ruleset });
    }

    if (!isLegacyDeckFormat(format)) {
      return Effect.fail(
        new ParseResult.Type(ast, raw, "Deck has neither a ruleset nor a legacy format"),
      );
    }

    return Effect.succeed({
      ...rest,
      format: null,
      ruleset: legacyRuleset(format),
    });
  },
  encode: (_encoded, _options, _ast, deck) => Effect.succeed(deck),
  strict: true,
});
