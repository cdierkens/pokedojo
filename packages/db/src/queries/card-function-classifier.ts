/**
 * CardFunctionClassifier — lazy, cached card function classification.
 *
 * Reads `card_functions`; on cache miss, fetches card text and classifies via
 * the Vertex AI client, then writes back. Emits per-tag confidence.
 */
import type { CardFunctionEntry } from "@pokedojo/types";

import { Context, Data, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

export interface CardFunctionClassifier {
  /** Classify a single card, using cache when available. */
  readonly classify: (
    cardId: string,
  ) => Effect.Effect<readonly CardFunctionEntry[], CardFunctionClassifierError>;

  /**
   * Classify many cards in parallel. Failures are skipped (returned map omits
   * them), so this never fails — callers get a best-effort partial result.
   */
  readonly classifyMany: (
    cardIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, readonly CardFunctionEntry[]>, never>;

  /**
   * Re-classify a card even when it is already cached, and write the fresh
   * result back. Refuses to overwrite `manual`/`seed` classifications — those
   * are returned unchanged with no LLM call.
   */
  readonly reclassify: (
    cardId: string,
  ) => Effect.Effect<readonly CardFunctionEntry[], CardFunctionClassifierError>;
}

export type CardFunctionClassifierError = CardFunctionClassifyError | FirestoreInfraError;

export class CardFunctionClassifyError extends Data.TaggedError("CardFunctionClassifyError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export const CardFunctionClassifier = Context.GenericTag<CardFunctionClassifier>(
  "@pokedojo/CardFunctionClassifier",
);
