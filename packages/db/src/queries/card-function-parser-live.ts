import type { FacetSpec, FunctionSelector, ParsedCardFunctionQuery } from "@pokedojo/logic";

import {
  extractExplicitAttackEnergy,
  extractExplicitCategory,
  extractExplicitType,
  normalizeCategory,
  normalizeEnergyType,
  renderTaxonomyPrompt,
  renderTypeVocabularyPrompt,
  stripAttackEnergyWords,
  stripCategoryWords,
} from "@pokedojo/logic";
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
    attackEnergy: Schema.optional(Schema.NullOr(Schema.String)),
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

const isVerb = Schema.is(Schema.Literal(...CARD_FUNCTION_VERBS));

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

        const functions = new Set<FunctionSelector>();
        for (const f of parsed.functions) {
          if (!isVerb(f.function)) continue;
          functions.add({ function: f.function, ...(f.target !== undefined ? { target: f.target } : {}) });
        }

        // A user who explicitly names a card kind ("pokemon", "supporter", …) is
        // unambiguous — extract it deterministically rather than trust the LLM.
        const explicitCategory = extractExplicitCategory(text);
        const category = explicitCategory ?? normalizeCategory(parsed.attributes.category);

        // An explicitly-named attack energy cost ("water energy attack") is a
        // hard, deterministic signal — extract it rather than trust the LLM.
        const explicitAttackEnergy = extractExplicitAttackEnergy(text);

        const rawType = parsed.attributes.type;
        // A deterministic "X pokemon"/"X-type" claim wins; otherwise trust the
        // LLM, dropping its `type` only when the attack-cost cue named that same
        // energy (a Pokémon's own type is never an attack cost).
        const type = extractExplicitType(text)
          ?? (rawType !== null && rawType !== undefined
            && !(explicitAttackEnergy !== undefined && normalizeEnergyType(rawType) === explicitAttackEnergy)
            ? rawType
            : undefined);

        const rawAttackEnergy = parsed.attributes.attackEnergy;
        const attackEnergy = explicitAttackEnergy
          ?? (rawAttackEnergy !== null && rawAttackEnergy !== undefined ? rawAttackEnergy : undefined);

        const canonicalType = normalizeEnergyType(type);
        const canonicalAttackEnergy = normalizeEnergyType(attackEnergy);
        const { hpMax, hpMin, retreatMax, stage } = parsed.attributes;
        const hp = {
          ...(hpMax !== null && hpMax !== undefined ? { max: hpMax } : {}),
          ...(hpMin !== null && hpMin !== undefined ? { min: hpMin } : {}),
        };

        const facets: FacetSpec = {
          ...(canonicalAttackEnergy !== undefined ? { attackEnergy: new Set([canonicalAttackEnergy]) } : {}),
          ...(category !== undefined ? { category: new Set([category]) } : {}),
          ...(functions.size > 0 ? { functions } : {}),
          ...(Object.keys(hp).length > 0 ? { hp } : {}),
          ...(retreatMax !== null && retreatMax !== undefined ? { retreat: { max: retreatMax } } : {}),
          ...(stage !== null && stage !== undefined ? { stage: new Set([stage]) } : {}),
          ...(canonicalType !== undefined ? { type: new Set([canonicalType]) } : {}),
        };

        const freeTextForVector = stripAttackEnergyWords(
          explicitCategory !== undefined
            ? stripCategoryWords(parsed.freeTextForVector, explicitCategory)
            : parsed.freeTextForVector,
        );

        return {
          facets,
          freeTextForVector,
          tilt: parsed.tilt,
        } satisfies ParsedCardFunctionQuery;
      }),
  };
}

function systemPrompt(): string {
  return `You are a Pokémon TCG search parser. Convert a free-text card query into a structured query.

Function definitions:
${renderTaxonomyPrompt()}

Energy types (use these canonical names; parenthesized words are alternate spellings the user may use):
${renderTypeVocabularyPrompt()}

Return JSON:
{
  "functions": [ { "function": "heal", "target": "damage" } ],
  "attributes": { "category": "trainer", "stage": "basic", "type": "water", "attackEnergy": "lightning", "hpMin": 300, "hpMax": null, "retreatMax": 2 },
  "freeTextForVector": "the original query, lightly normalized for semantic search",
  "tilt": "dense" | "sparse" | "structured" | "none"
}

- "functions" lists the card functions the user wants. Set "target" when the user names one — e.g. "item lock" → { "function": "lock", "target": "item" }, "retreat lock" → { "function": "lock", "target": "retreat" }. Use the listed targets for the verb; omit target when unclear.
- "attributes" are HARD FILTERS on the card being searched. ONLY set an attribute when the user EXPLICITLY states that property of the card they want — never infer it from context. Examples: set hpMin only when the user gives a specific number ("300 HP"); set type only when the user names a type ("water"); set category only when the user names a kind ("a trainer", "an energy"). A query like "what heals a big ex" is looking for a HEAL card, not a Pokémon — "big ex" is context about the target, so attributes must be {}. When in doubt, leave attributes empty.
- "type" is the Pokémon's OWN type ("water pokemon", "dark pokemon") — the kind of Pokémon the user wants. "attackEnergy" is the ENERGY COST of an attack ("water energy attack", "attack that costs lightning") — a card that has an attack using that energy. These are different: a Water Pokémon whose attack costs Fire is "type":"water", NOT "attackEnergy":"water". Emit the energy NAME ONLY (e.g. "water"), never the phrase "water energy".
- "tilt" picks the dominant retrieval modality when the query is clearly dominated by one, else "none".
- If the query is just a card name or literal phrase, set tilt to "sparse" and put the text in freeTextForVector.`;
}

export const CardFunctionQueryParserLive = Layer.effect(
  CardFunctionQueryParserTag,
  Effect.map(VertexAiTag, (vertex) => makeCardFunctionQueryParser(vertex)),
);
