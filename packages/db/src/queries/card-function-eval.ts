import type { CardFunctionVerb } from "@pokedojo/types";

import { Data, Effect, Schema } from "effect";

import type { VertexAiService } from "../llm/vertex.js";
import type { CardSearch } from "./card-search.js";

import {
  applyPrimary,
  buildCardPrompt,
  buildSystemPrompt,
  LlmResponseSchema,
  normalizeEntries,
} from "./card-function-classifier-firestore.js";

/**
 * Golden eval — a labeled set of cards against which the classifier is checked.
 *
 * Each case runs the real prompt + validation pipeline (fresh LLM call, no
 * cache/seed short-circuit) and compares the resulting function verbs to the
 * expected set. This is the acceptance gate for classifier prompt changes.
 */

export interface EvalCase {
  readonly cardId: string;
  /** Function verbs the classifier must produce for this card. */
  readonly expected: readonly CardFunctionVerb[];
  /** Function × target relations the classifier must produce (pins closed vocabularies). */
  readonly expectedTargets?: readonly EvalTargetExpectation[];
  /** Function verbs that MUST NOT appear for this card. */
  readonly forbidden?: readonly CardFunctionVerb[];
}

export interface EvalTargetExpectation {
  readonly function: CardFunctionVerb;
  readonly target: string;
}

export const CARD_FUNCTION_EVAL_CASES: readonly EvalCase[] = [
  { cardId: "sv06.5-038", expected: ["draw", "snipe"], forbidden: ["gust"] }, // Fezandipiti ex
  { cardId: "me01-114", expected: ["gust"] }, // Boss's Orders
  { cardId: "sv05-157", expected: ["gust", "pivot"] }, // Prime Catcher
  { cardId: "me01-073", expected: ["gust"] }, // Hariyama
  { cardId: "me01-130", expected: ["pivot"] }, // Switch
  { cardId: "me01-166", expected: ["pivot"] }, // Air Balloon
  { cardId: "sv08-076", expected: ["pivot"] }, // Latias ex
  { cardId: "sv06.5-020", expected: ["snipe"] }, // Dusknoir
  { cardId: "sv06-130", expected: ["spread"], forbidden: ["snipe", "gust"] }, // Dragapult ex
  { cardId: "sv08.5-004", expected: ["lock"], expectedTargets: [{ function: "lock", target: "item" }] }, // Budew — Itchy Pollen
  { cardId: "sv06-153", expected: ["lock"], expectedTargets: [{ function: "lock", target: "tool" }] }, // Jamming Tower
  { cardId: "me02.5-044", expected: ["lock"], expectedTargets: [{ function: "lock", target: "retreat" }] }, // Sneasel — Beset
  { cardId: "sv08-045", expected: ["lock"], expectedTargets: [{ function: "lock", target: "attack" }] }, // Walrein — Frigid Fangs
  { cardId: "sv06-094", expected: ["lock"], expectedTargets: [{ function: "lock", target: "supporter" }] }, // Scream Tail ex — Scream
];

export interface EvalResult {
  readonly actual: readonly CardFunctionVerb[];
  readonly cardId: string;
  readonly expected: readonly CardFunctionVerb[];
  readonly message?: string;
  readonly passed: boolean;
}

export class CardFunctionEvalError extends Data.TaggedError("CardFunctionEvalError")<{
  readonly cardId?: string;
  readonly cause?: unknown;
  readonly message: string;
}> {}

export function evalCase(
  cards: CardSearch,
  vertex: VertexAiService,
  c: EvalCase,
): Effect.Effect<EvalResult, CardFunctionEvalError> {
  return Effect.gen(function* () {
    const card = yield* cards.getByDocId(c.cardId).pipe(
      Effect.mapError(
        (e) => new CardFunctionEvalError({ cardId: c.cardId, cause: e, message: `card lookup failed: ${String(e)}` }),
      ),
    );
    if (card === null) {
      return yield* Effect.fail(new CardFunctionEvalError({ cardId: c.cardId, message: `card ${c.cardId} not found` }));
    }

    const raw = yield* vertex
      .generateJson({
        maxOutputTokens: 2048,
        model: "gemini-2.5-flash",
        prompt: buildCardPrompt(card),
        systemPrompt: buildSystemPrompt(),
      })
      .pipe(
        Effect.mapError(
          (e) => new CardFunctionEvalError({ cardId: c.cardId, cause: e, message: `LLM failed: ${e.message}` }),
        ),
      );

    const parsed = yield* Schema.decodeUnknown(LlmResponseSchema)(raw).pipe(
      Effect.mapError(
        (e) => new CardFunctionEvalError({ cardId: c.cardId, cause: e, message: `invalid LLM response: ${String(e)}` }),
      ),
    );

    const entries = applyPrimary(normalizeEntries(parsed.entries));
    const actual = [...new Set(entries.map((e) => e.function))];
    const missing = c.expected.filter((v) => !actual.includes(v));
    const forbiddenHit = (c.forbidden ?? []).filter((v) => actual.includes(v));
    const targetMisses = (c.expectedTargets ?? []).filter(
      (expected) => !entries.some((e) => e.function === expected.function && e.target === expected.target),
    );
    const passed = missing.length === 0 && forbiddenHit.length === 0 && targetMisses.length === 0;
    const message = passed
      ? undefined
      : `missing=[${missing.join(",") || "-"}] forbidden=[${forbiddenHit.join(",") || "-"}] target-miss=[${targetMisses.map((t) => `${t.function}:${t.target}`).join(",") || "-"}]`;

    return { actual, cardId: c.cardId, expected: c.expected, message, passed };
  });
}

/** Run every eval case, returning a result per case. Never fails — per-case errors become failed results. */
export function runCardFunctionEval(
  cards: CardSearch,
  vertex: VertexAiService,
): Effect.Effect<readonly EvalResult[], never> {
  return Effect.gen(function* () {
    const outcomes = yield* Effect.all(
      CARD_FUNCTION_EVAL_CASES.map((c) => evalCase(cards, vertex, c).pipe(Effect.either)),
      { concurrency: 4 },
    );
    return outcomes.map((outcome, i) => {
      const c = CARD_FUNCTION_EVAL_CASES[i];
      if (outcome._tag === "Right") return outcome.right;
      return {
        actual: [],
        cardId: c?.cardId ?? "",
        expected: c?.expected ?? [],
        message: outcome.left.message,
        passed: false,
      };
    });
  });
}
