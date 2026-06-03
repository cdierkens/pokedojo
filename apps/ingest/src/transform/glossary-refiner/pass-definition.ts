import type { GlossaryDoc } from "@pokedojo/types";

import { Effect, Schema } from "effect";

import type { GeminiServiceApi } from "../../summarize/gemini.js";

import { PassExecutionError } from "../errors.js";
import { promptHash } from "../prompt-hash.js";
import { buildGlossaryDefinitionPrompt, GLOSSARY_DEFINITION_SYSTEM_PROMPT } from "./prompts/definition.js";
import { GlossaryDefinitionResponseSchema } from "./schemas.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DefinitionPassContext {
  readonly llm: GeminiServiceApi;
  readonly runId: string;
}

export interface DefinitionResult {
  readonly definition: string;
  readonly promptHash: string;
  readonly relatedTerms: readonly string[];
  readonly termId: string;
}

// ---------------------------------------------------------------------------
// Pass-shaped function
// ---------------------------------------------------------------------------

/**
 * Run definition improvement for a batch of glossary terms.
 * Takes terms from Firestore (already filtered by caller to eligible ones)
 * and returns improved definitions from Gemini.
 */
export function executeDefinitionPass(
  terms: readonly GlossaryDoc[],
  ctx: DefinitionPassContext,
): Effect.Effect<readonly DefinitionResult[], PassExecutionError> {
  return Effect.gen(function* () {
    const results: DefinitionResult[] = [];
    const hash = promptHash(GLOSSARY_DEFINITION_SYSTEM_PROMPT);

    for (const term of terms) {
      if (term.usageContexts.length === 0) {
        yield* Effect.logDebug(
          `Skipping ${term.id}: no usage contexts for definition improvement`,
        );
        continue;
      }

      const prompt = buildGlossaryDefinitionPrompt({
        aliases: term.aliases,
        definition: term.definition,
        name: term.name,
        usageContexts: term.usageContexts,
      });

      const raw = yield* ctx.llm.generateJson({
        maxOutputTokens: 1024,
        model: "gemini-2.5-flash",
        prompt,
        systemPrompt: GLOSSARY_DEFINITION_SYSTEM_PROMPT,
      }).pipe(
        Effect.mapError((e) =>
          new PassExecutionError({
            message: `LLM call failed for ${term.id}: ${String(e)}`,
            pass: "glossary-definition",
          }),
        ),
      );

      const parsed = yield* Schema.decodeUnknown(GlossaryDefinitionResponseSchema)(raw).pipe(
        Effect.mapError((e) =>
          new PassExecutionError({
            message: `Schema validation failed for ${term.id}: ${String(e)}`,
            pass: "glossary-definition",
          }),
        ),
      );

      results.push({
        definition: parsed.definition,
        promptHash: hash,
        relatedTerms: parsed.relatedTerms,
        termId: term.id,
      });
    }

    return results;
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Filter glossary terms eligible for definition improvement.
 * Criteria: confidence === "extracted", frequency >= minFreq, distinct sources >= minSources.
 */
export function filterEligibleTerms(
  terms: readonly GlossaryDoc[],
  options: { readonly minFrequency: number; readonly minSources: number },
): GlossaryDoc[] {
  return terms.filter((term) => {
    if (term.confidence !== "extracted") return false;
    if (term.frequency < options.minFrequency) return false;
    const distinctSources = new Set(term.sourceRefs.map((ref) => ref.source));
    return distinctSources.size >= options.minSources;
  });
}
