import type { ProReplayScenario } from "@pokedojo/types";

import { ProReplayScenarioSchema } from "@pokedojo/types";
import { Effect, Schema } from "effect";

import type { Pass, PassContext } from "../types.js";
import type { VodAnnotation } from "./schemas.js";

import { PassExecutionError } from "../errors.js";
import { VodExtractionSchema } from "./schemas.js";

// ---------------------------------------------------------------------------
// LLM response schema (what we expect back from the model)
// ---------------------------------------------------------------------------

const ProReplayLLMResponseSchema = Schema.Struct({
  scenarios: Schema.Array(Schema.Struct({
    actions: ProReplayScenarioSchema.fields.actions,
    decklists: ProReplayScenarioSchema.fields.decklists,
    description: Schema.String,
    difficulty: Schema.Literal("advanced", "beginner", "intermediate"),
    initialBoard: ProReplayScenarioSchema.fields.initialBoard,
    sourceMatch: ProReplayScenarioSchema.fields.sourceMatch,
    title: Schema.String,
    turnNumber: Schema.Number,
    winnerSide: Schema.Literal("a", "b"),
  })),
});

// ---------------------------------------------------------------------------
// System prompt (placeholder — will be expanded in task 3.2)
// ---------------------------------------------------------------------------

export const PRO_REPLAY_SYSTEM_PROMPT = `You are a Pokémon TCG analysis engine.
Given a match extraction and annotation, produce structured replay scenarios
for the winning player's key decision turns.`;

// ---------------------------------------------------------------------------
// Pass 3: Pro Replay Scenario Generation
// ---------------------------------------------------------------------------

export const proReplayPass: Pass<VodAnnotation, ProReplayScenario> = {
  execute: (input: readonly VodAnnotation[], ctx: PassContext) =>
    Effect.gen(function* () {
      const results: ProReplayScenario[] = [];

      // Get extraction data from the accumulator
      const rawExtractions = ctx.passOutputs.extraction ?? [];
      const validatedItems = Array.isArray(rawExtractions) ? rawExtractions : [];
      const extractions = validatedItems.flatMap((item) => {
        const result = Schema.decodeUnknownEither(VodExtractionSchema, {
          onExcessProperty: "ignore",
        })(item);
        return result._tag === "Right" ? [result.right] : [];
      });

      for (const annotation of input) {
        if (annotation.key_decision_points.length === 0) continue;

        // Find matching extraction by source_item_id
        const extraction = extractions.find(
          (e) => e.source_item_id === annotation.source_item_id,
        );

        if (!extraction) continue;

        const raw = yield* ctx.llm.generateJson({
          maxOutputTokens: 32768,
          model: "gemini-2.5-pro",
          prompt: JSON.stringify({ annotation, decklists: ctx.decklists, extraction }),
          systemPrompt: PRO_REPLAY_SYSTEM_PROMPT,
        }).pipe(
          Effect.mapError(
            (e) =>
              new PassExecutionError({
                message: `LLM call failed for ${annotation.source_item_id}: ${e.message}`,
                pass: "pro-replay",
              }),
          ),
        );

        const parsed = yield* Schema.decodeUnknown(ProReplayLLMResponseSchema, {
          onExcessProperty: "ignore",
        })(raw).pipe(
          Effect.mapError(
            (e) =>
              new PassExecutionError({
                message: `Schema validation failed for ${annotation.source_item_id}: ${String(e)}`,
                pass: "pro-replay",
              }),
          ),
        );

        const scenarios: ProReplayScenario[] = parsed.scenarios.map((s, i) => {
          const dp = annotation.key_decision_points[i];
          const scenarioSlug = `${annotation.source_item_id}:turn-${dp?.turn_number ?? s.turnNumber}`;

          return Schema.decodeUnknownSync(ProReplayScenarioSchema, {
            onExcessProperty: "ignore",
          })({
            ...s,
            generatedAt: new Date().toISOString(),
            gymSlug: "play-like-a-pro",
            runId: ctx.runId,
            slug: scenarioSlug,
            sourceItemId: annotation.source_item_id,
          });
        });

        results.push(...scenarios);
      }

      return results;
    }),
  name: "pro-replay",
  outputSchema: ProReplayScenarioSchema,
  outputTable: "pro_replay_scenarios",
};
