import { Effect, Schema } from "effect";

import type { Pass, PassContext } from "../types.js";

import { PassExecutionError } from "../errors.js";
import { promptHash } from "../prompt-hash.js";
import { extractTextFromItem } from "./extract-text.js";
import { buildGlossaryExtractionPrompt, GLOSSARY_EXTRACTION_SYSTEM_PROMPT } from "./prompts/extraction.js";
import { type GlossaryExtractedTerm, GlossaryExtractedTermSchema, GlossaryExtractionResponseSchema } from "./schemas.js";

// ---------------------------------------------------------------------------
// Input / Output shapes
// ---------------------------------------------------------------------------

export interface GlossaryExtractionOutput {
  readonly extracted_at: string;
  readonly prompt_hash: string;
  readonly run_id: string;
  readonly source: string;
  readonly source_item_id: string;
  readonly terms: readonly GlossaryExtractedTerm[];
}

interface GlossaryExtractionInput {
  readonly content_type: string;
  readonly metadata: unknown;
  readonly source: string;
  readonly source_item_id: string;
  readonly title: string;
}

// ---------------------------------------------------------------------------
// Output schema for BQ persistence
// ---------------------------------------------------------------------------

const GlossaryExtractionOutputSchema = Schema.Struct({
  extracted_at: Schema.String,
  prompt_hash: Schema.String,
  run_id: Schema.String,
  source: Schema.String,
  source_item_id: Schema.String,
  terms: Schema.Array(GlossaryExtractedTermSchema),
});

// ---------------------------------------------------------------------------
// Pass definition
// ---------------------------------------------------------------------------

export const glossaryExtractionPass: Pass<GlossaryExtractionInput, GlossaryExtractionOutput> = {
  execute: (input: readonly GlossaryExtractionInput[], ctx: PassContext) =>
    Effect.gen(function* () {
      const results: GlossaryExtractionOutput[] = [];
      const hash = promptHash(GLOSSARY_EXTRACTION_SYSTEM_PROMPT);

      for (const item of input) {
        const text = extractTextFromItem(item);
        if (!text) {
          yield* Effect.logDebug(
            `Skipping ${item.source_item_id}: no extractable text for ${item.content_type}`,
          );
          continue;
        }

        const prompt = buildGlossaryExtractionPrompt(text);
        const raw = yield* ctx.llm.generateJson({
          maxOutputTokens: 4096,
          model: "gemini-2.5-flash",
          prompt,
          systemPrompt: GLOSSARY_EXTRACTION_SYSTEM_PROMPT,
        }).pipe(
          Effect.mapError((e) =>
            new PassExecutionError({
              message: `LLM call failed for ${item.source_item_id}: ${String(e)}`,
              pass: "glossary-extraction",
            }),
          ),
        );

        const parsed = yield* Schema.decodeUnknown(GlossaryExtractionResponseSchema)(raw).pipe(
          Effect.mapError((e) =>
            new PassExecutionError({
              message: `Schema validation failed for ${item.source_item_id}: ${String(e)}`,
              pass: "glossary-extraction",
            }),
          ),
        );

        results.push({
          extracted_at: new Date().toISOString(),
          prompt_hash: hash,
          run_id: ctx.runId,
          source: item.source,
          source_item_id: item.source_item_id,
          terms: parsed.terms,
        });
      }

      return results;
    }),
  name: "glossary-extraction",
  outputSchema: GlossaryExtractionOutputSchema,
  outputTable: "glossary_extractions",
};
