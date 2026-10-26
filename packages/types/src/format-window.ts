import { Effect, ParseResult, Schema as S } from "effect";

import { FormatWindowLabelSchema } from "./deck.js";
import { RulesetRefSchema } from "./ruleset.js";

/** Canonical ISO-8601 instant, exactly the output of `Date.toISOString()`. */
const IsoInstantSchema = S.transformOrFail(S.String, S.String, {
  decode: (value, _options, ast) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) || date.toISOString() !== value
      ? Effect.fail(new ParseResult.Type(ast, value, "Expected an ISO-8601 instant"))
      : Effect.succeed(value);
  },
  encode: (value) => Effect.succeed(value),
  strict: true,
});

/** The ingest-owned current set window for a ruleset. */
export const FormatWindowDocSchema = S.Struct({
  fetchedAt: IsoInstantSchema,
  label: FormatWindowLabelSchema,
  ruleset: RulesetRefSchema,
  sourceUrl: S.NonEmptyString,
});

export type FormatWindowDoc = S.Schema.Type<typeof FormatWindowDocSchema>;
