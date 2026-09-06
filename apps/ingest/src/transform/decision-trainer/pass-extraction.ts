import { Effect, Schema } from "effect";

import type { Pass, PassContext } from "../types.js";
import type { VodExtraction } from "./schemas.js";

import { PassExecutionError } from "../errors.js";
import { promptHash } from "../prompt-hash.js";
import { normalizeActions } from "./normalize-actions.js";
import { buildExtractionPrompt, EXTRACTION_SYSTEM_PROMPT } from "./prompts/extraction.js";
import { ExtractionLLMResponseSchema, VodExtractionSchema } from "./schemas.js";

// ---------------------------------------------------------------------------
// Input shape (subset of RawItemRow relevant to this pass)
// ---------------------------------------------------------------------------

interface ExtractionInput {
  readonly content_type: string;
  readonly metadata: unknown;
  readonly source_item_id: string;
}

// ---------------------------------------------------------------------------
// Pass definition
// ---------------------------------------------------------------------------

export const extractionPass: Pass<ExtractionInput, VodExtraction> = {
  execute: (input: readonly ExtractionInput[], ctx: PassContext) =>
    Effect.gen(function* () {
      const results: VodExtraction[] = [];
      const hash = promptHash(EXTRACTION_SYSTEM_PROMPT);

      for (const item of input) {
        const transcript = extractTranscript(item.metadata);
        if (!transcript) {
          yield* Effect.logWarning(
            `Skipping ${item.source_item_id}: no transcript in metadata`,
          );
          continue;
        }

        const prompt = buildExtractionPrompt(transcript);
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
                    message: `JSON parse failed for ${item.source_item_id}`,
                    pass: "extraction",
                  }),
                  try: () => JSON.parse(text),
                }),
              ),
              Effect.mapError((e) =>
                new PassExecutionError({
                  message: `LLM call failed for ${item.source_item_id}: ${e.message}`,
                  pass: "extraction",
                }),
              ),
            )
          : ctx.llm.generateJson({
              maxOutputTokens: 65536,
              model: "gemini-2.5-flash",
              prompt,
              systemPrompt: EXTRACTION_SYSTEM_PROMPT,
            }).pipe(
              Effect.mapError((e) =>
                new PassExecutionError({
                  message: `LLM call failed for ${item.source_item_id}: ${e.message}`,
                  pass: "extraction",
                }),
              ),
            )
        );

        const parsed = yield* Schema.decodeUnknown(ExtractionLLMResponseSchema)(raw).pipe(
          Effect.mapError(
            (e) =>
              new PassExecutionError({
                message: `Schema validation failed for ${item.source_item_id}: ${String(e)}`,
                pass: "extraction",
              }),
          ),
        );

        // Normalize lenient LLM actions → strict GameEntry before persistence
        const normalizedTurns = parsed.turns.map((turn) => ({
          ...turn,
          actions: normalizeActions(turn.actions),
        }));

        results.push({
          extracted_at: new Date().toISOString(),
          match_metadata: parsed.match_metadata,
          prompt_hash: hash,
          row_id: `${item.source_item_id}:${ctx.runId}`,
          run_id: ctx.runId,
          source_item_id: item.source_item_id,
          turn_count: normalizedTurns.length,
          turns: normalizedTurns,
        });
      }

      return results;
    }),
  name: "extraction",
  outputSchema: VodExtractionSchema,
  outputTable: "vod_extractions",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractTranscript(metadata: unknown): string | undefined {
  if (metadata == null) return undefined;
  // BQ SDK may return JSON columns as strings or parsed objects
  const obj = parseMetadataObject(metadata);
  if (!obj) return undefined;
  // Support both "transcript_text" (BQ column name) and "transcript" (legacy)
  const raw = obj.transcript_text ?? obj.transcript;
  const val = raw === "__unavailable__" ? null : raw;
  return typeof val === "string" && val.length > 0 ? val : undefined;
}

function parseMetadataObject(metadata: unknown): Record<string, unknown> | undefined {
  if (typeof metadata === "string") {
    const parsed: unknown = safeJsonParse(metadata);
    if (parsed && typeof parsed === "object") {
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- justified: JSON.parse returns unknown, narrowed via typeof
      return parsed as Record<string, unknown>;
    }
    return undefined;
  }
  if (typeof metadata === "object") {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- justified: narrowed via typeof above
    return metadata as Record<string, unknown>;
  }
  return undefined;
}

function safeJsonParse(str: string): unknown {
  return Effect.runSync(
    Effect.try({ catch: () => undefined, try: () => JSON.parse(str) }),
  );
}
