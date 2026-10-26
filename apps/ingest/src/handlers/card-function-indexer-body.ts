import type { Ruleset } from "@pokedojo/logic";

import { RULESETS } from "@pokedojo/logic";
import { Schema } from "effect";

/** `ruleset` is canonical; `format` remains a compatibility alias for old scripts. */
export const CardFunctionIndexerBodySchema = Schema.Struct({
  format: Schema.optional(Schema.Literal(...RULESETS)),
  ruleset: Schema.optional(Schema.Literal(...RULESETS)),
});

export type CardFunctionIndexerBody = Schema.Schema.Type<typeof CardFunctionIndexerBodySchema>;

export function resolveRulesetBody(body: CardFunctionIndexerBody): Ruleset {
  return body.ruleset ?? body.format ?? "standard";
}
