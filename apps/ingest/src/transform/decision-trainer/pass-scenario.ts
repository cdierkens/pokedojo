import { Effect, Schema } from "effect";

import type { Pass, PassContext } from "../types.js";
import type { DecisionScenario, VodAnnotation } from "./schemas.js";

import { PassExecutionError } from "../errors.js";
import { promptHash } from "../prompt-hash.js";
import { buildScenarioPrompt, SCENARIO_SYSTEM_PROMPT } from "./prompts/scenario.js";
import { DecisionScenarioSchema, ScenarioLLMResponseSchema, VodExtractionSchema } from "./schemas.js";

// ---------------------------------------------------------------------------
// Pass 3: Scenario Generation
// ---------------------------------------------------------------------------

export const scenarioPass: Pass<VodAnnotation, DecisionScenario> = {
  execute: (input: readonly VodAnnotation[], ctx: PassContext) =>
    Effect.gen(function* () {
      const results: DecisionScenario[] = [];

      // Get extraction data from the accumulator — validate with schema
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

        if (!extraction) {
          continue;
        }

        const userPrompt = buildScenarioPrompt(extraction, annotation);
        const hash = promptHash(SCENARIO_SYSTEM_PROMPT);

        const raw = yield* (ctx.cacheName
          ? ctx.llm.generateWithCache({
              cacheName: ctx.cacheName,
              jsonMode: true,
              maxOutputTokens: 16384,
              model: "gemini-2.5-pro",
              prompt: userPrompt,
            }).pipe(
              Effect.flatMap((text) =>
                Effect.try({
                  catch: () => new PassExecutionError({
                    message: `JSON parse failed for ${annotation.source_item_id}`,
                    pass: "scenario",
                  }),
                  try: () => JSON.parse(text),
                }),
              ),
              Effect.mapError((e) =>
                new PassExecutionError({
                  message: `LLM call failed for ${annotation.source_item_id}: ${e.message}`,
                  pass: "scenario",
                }),
              ),
            )
          : ctx.llm.generateJson({
              maxOutputTokens: 16384,
              model: "gemini-2.5-pro",
              prompt: userPrompt,
              systemPrompt: SCENARIO_SYSTEM_PROMPT,
            }).pipe(
              Effect.mapError(
                (e) =>
                  new PassExecutionError({
                    message: `LLM call failed for ${annotation.source_item_id}: ${e.message}`,
                    pass: "scenario",
                  }),
              ),
            )
        );

        const parsed = yield* Schema.decodeUnknown(ScenarioLLMResponseSchema, {
          onExcessProperty: "ignore",
        })(raw).pipe(
          Effect.mapError(
            (e) =>
              new PassExecutionError({
                message: `Schema validation failed for ${annotation.source_item_id}: ${String(e)}`,
                pass: "scenario",
              }),
          ),
        );

        const scenarios: DecisionScenario[] = parsed.scenarios.map((s, i) => {
          const dp = annotation.key_decision_points[i];
          const rawId = `${annotation.source_item_id}-turn-${dp?.turn_number ?? i}`;
          const scenarioId = rawId
            .replace(/[^a-zA-Z0-9-]/g, "-")
            .replace(/-+/g, "-")
            .replace(/^-|-$/g, "")
            .toLowerCase();

          return Schema.decodeUnknownSync(DecisionScenarioSchema, {
            onExcessProperty: "ignore",
          })({
            ...s,
            decks: {
              a: annotation.match_metadata.deck_a,
              b: annotation.match_metadata.deck_b,
            },
            difficulty: dp?.difficulty ?? "intermediate",
            event_name: annotation.match_metadata.event,
            generated_at: new Date().toISOString(),
            players: {
              a: annotation.match_metadata.player_a,
              b: annotation.match_metadata.player_b,
            },
            prompt_hash: hash,
            row_id: `${ctx.runId}:scenario:${scenarioId}`,
            run_id: ctx.runId,
            scenario_id: scenarioId,
            source_item_id: annotation.source_item_id,
            turn_number: dp?.turn_number ?? 0,
          });
        });

        results.push(...scenarios);
      }

      return results;
    }),
  name: "scenario",
  outputSchema: DecisionScenarioSchema,
  outputTable: "decision_scenarios",
};
