import type { ParsedCardFunctionQuery } from "@pokedojo/logic";

import { extractExplicitCategory, normalizeCategory, renderTaxonomyPrompt, stripCategoryWords } from "@pokedojo/logic";
import { CARD_FUNCTION_VERBS } from "@pokedojo/types";
import { Effect, Layer, Schema } from "effect";

import type { VertexAiService } from "../llm/vertex.js";

import { VertexAiService as VertexAiTag } from "../llm/vertex.js";
import {
  CardFunctionParseError,
  type CardFunctionQueryParser,
  CardFunctionQueryParser as CardFunctionQueryParserTag,
} from "./card-function-parser.js";

const ParserResponseSchema = Schema.Struct({
  attributes: Schema.Struct({
    category: Schema.optional(Schema.NullOr(Schema.String)),
    hpMax: Schema.optional(Schema.NullOr(Schema.Number)),
    hpMin: Schema.optional(Schema.NullOr(Schema.Number)),
    retreatMax: Schema.optional(Schema.NullOr(Schema.Number)),
    stage: Schema.optional(Schema.NullOr(Schema.Literal("basic", "stage1", "stage2"))),
    type: Schema.optional(Schema.NullOr(Schema.String)),
  }),
  freeTextForVector: Schema.String,
  functions: Schema.Array(Schema.Struct({
    function: Schema.String,
    target: Schema.optional(Schema.String),
  })),
  tilt: Schema.Literal("none", "dense", "sparse", "structured"),
});

const VALID_VERBS = new Set<string>(CARD_FUNCTION_VERBS);

export function makeCardFunctionQueryParser(vertex: VertexAiService): CardFunctionQueryParser {
  return {
    parse: (text) =>
      Effect.gen(function* () {
        const raw = yield* vertex.generateJson({
          maxOutputTokens: 1024,
          model: "gemini-2.5-flash",
          prompt: text,
          systemPrompt: systemPrompt(),
        }).pipe(
          Effect.mapError(
            (e) =>
              new CardFunctionParseError({
                cause: e,
                message: `Vertex AI query parsing failed: ${e.message}`,
              }),
          ),
        );

        const parsed = yield* Schema.decodeUnknown(ParserResponseSchema)(raw).pipe(
          Effect.mapError((e) => new CardFunctionParseError({ message: `Invalid parser response: ${String(e)}` })),
        );

        const functions = parsed.functions
          .filter((f) => VALID_VERBS.has(f.function))
          .map((f) => ({
            function: f.function,
            ...(f.target !== undefined ? { target: f.target } : {}),
          }));

        // A user who explicitly names a card kind ("pokemon", "supporter", …) is
        // unambiguous — extract it deterministically rather than trust the LLM.
        const explicitCategory = extractExplicitCategory(text);
        const category = explicitCategory ?? normalizeCategory(parsed.attributes.category);

        const attributes: ParsedCardFunctionQuery["attributes"] = {
          ...(category !== undefined ? { category } : {}),
          ...(parsed.attributes.stage !== null && parsed.attributes.stage !== undefined ? { stage: parsed.attributes.stage } : {}),
          ...(parsed.attributes.type !== null && parsed.attributes.type !== undefined ? { type: parsed.attributes.type } : {}),
          ...(parsed.attributes.hpMin !== null && parsed.attributes.hpMin !== undefined ? { hpMin: parsed.attributes.hpMin } : {}),
          ...(parsed.attributes.hpMax !== null && parsed.attributes.hpMax !== undefined ? { hpMax: parsed.attributes.hpMax } : {}),
          ...(parsed.attributes.retreatMax !== null && parsed.attributes.retreatMax !== undefined ? { retreatMax: parsed.attributes.retreatMax } : {}),
        };

        const freeTextForVector = explicitCategory !== undefined
          ? stripCategoryWords(parsed.freeTextForVector, explicitCategory)
          : parsed.freeTextForVector;

        return {
          attributes,
          freeTextForVector,
          functions,
          tilt: parsed.tilt,
        } satisfies ParsedCardFunctionQuery;
      }),
  };
}

function systemPrompt(): string {
  return `You are a Pokémon TCG search parser. Convert a free-text card query into a structured query.

Function definitions:
${renderTaxonomyPrompt()}

Return JSON:
{
  "functions": [ { "function": "heal", "target": "damage" } ],
  "attributes": { "category": "trainer", "stage": "basic", "type": "water", "hpMin": 300, "hpMax": null, "retreatMax": 2 },
  "freeTextForVector": "the original query, lightly normalized for semantic search",
  "tilt": "dense" | "sparse" | "structured" | "none"
}

- "functions" lists the card functions the user wants. Set "target" when the user names one — e.g. "item lock" → { "function": "lock", "target": "item" }, "retreat lock" → { "function": "lock", "target": "retreat" }. Use the listed targets for the verb; omit target when unclear.
- "attributes" are HARD FILTERS on the card being searched. ONLY set an attribute when the user EXPLICITLY states that property of the card they want — never infer it from context. Examples: set hpMin only when the user gives a specific number ("300 HP"); set type only when the user names a type ("water"); set category only when the user names a kind ("a trainer", "an energy"). A query like "what heals a big ex" is looking for a HEAL card, not a Pokémon — "big ex" is context about the target, so attributes must be {}. When in doubt, leave attributes empty.
- "tilt" picks the dominant retrieval modality when the query is clearly dominated by one, else "none".
- If the query is just a card name or literal phrase, set tilt to "sparse" and put the text in freeTextForVector.`;
}

export const CardFunctionQueryParserLive = Layer.effect(
  CardFunctionQueryParserTag,
  Effect.map(VertexAiTag, (vertex) => makeCardFunctionQueryParser(vertex)),
);
