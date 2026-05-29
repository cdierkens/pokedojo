import { Effect, Schema } from "effect";

import type { Pass, PassContext } from "../types.js";
import type { VodAnnotation, VodExtraction } from "./schemas.js";

import { PassExecutionError } from "../errors.js";
import { promptHash } from "../prompt-hash.js";
import { ANNOTATION_SYSTEM_PROMPT, buildAnnotationPrompt } from "./prompts/annotation.js";
import { AnnotationLLMResponseSchema, VodAnnotationSchema } from "./schemas.js";

// ---------------------------------------------------------------------------
// Pass definition
// ---------------------------------------------------------------------------

export const annotationPass: Pass<VodExtraction, VodAnnotation> = {
  execute: (input: readonly VodExtraction[], ctx: PassContext) =>
    Effect.gen(function* () {
      const results: VodAnnotation[] = [];
      const hash = promptHash(ANNOTATION_SYSTEM_PROMPT);

      for (const extraction of input) {
        const prompt = buildAnnotationPrompt(extraction);
        const raw = yield* (ctx.cacheName
          ? ctx.llm.generateWithCache({
              cacheName: ctx.cacheName,
              jsonMode: true,
              maxOutputTokens: 65536,
              model: "gemini-2.5-pro",
              prompt,
            }).pipe(
              Effect.flatMap((text) =>
                Effect.try({
                  catch: () => new PassExecutionError({
                    message: `JSON parse failed for ${extraction.source_item_id}`,
                    pass: "annotation",
                  }),
                  try: () => JSON.parse(text),
                }),
              ),
              Effect.mapError((e) =>
                new PassExecutionError({
                  message: `LLM call failed for ${extraction.source_item_id}: ${e.message}`,
                  pass: "annotation",
                }),
              ),
            )
          : ctx.llm.generateJson({
              maxOutputTokens: 65536,
              model: "gemini-2.5-pro",
              prompt,
              systemPrompt: ANNOTATION_SYSTEM_PROMPT,
            }).pipe(
              Effect.mapError((e) =>
                new PassExecutionError({
                  message: `LLM call failed for ${extraction.source_item_id}: ${e.message}`,
                  pass: "annotation",
                }),
              ),
            )
        );

        const parsed = yield* Schema.decodeUnknown(AnnotationLLMResponseSchema)(raw).pipe(
          Effect.mapError(
            (e) =>
              new PassExecutionError({
                message: `Schema validation failed for ${extraction.source_item_id}: ${String(e)}`,
                pass: "annotation",
              }),
          ),
        );

        results.push({
          annotated_at: new Date().toISOString(),
          annotated_turns: parsed.annotated_turns,
          key_decision_points: parsed.key_decision_points,
          match_metadata: extraction.match_metadata,
          prompt_hash: hash,
          row_id: `${extraction.source_item_id}:annotation:${ctx.runId}`,
          run_id: ctx.runId,
          source_item_id: extraction.source_item_id,
        });
      }

      return results;
    }),
  name: "annotation",
  outputSchema: VodAnnotationSchema,
  outputTable: "vod_annotations",
};
