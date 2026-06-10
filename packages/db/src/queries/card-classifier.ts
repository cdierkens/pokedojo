/**
 * CardClassifier — Effect service for retrieving card role classifications.
 *
 * Responsibilities:
 * 1. Read cached classifications from Firestore
 * 2. Identify unclassified cards
 * 3. Classify via LLM (Gemini) on cache miss
 * 4. Write new classifications back to Firestore
 * 5. Return complete CardRoleMap for all requested cards
 *
 * The classifier is the ONLY place card-level intelligence lives.
 * It reads card text/abilities/attacks and determines which axes
 * each card contributes to and how strongly.
 */
import { Context, Effect } from "effect";

import type { CardRoleEntry } from "@pokedojo/logic";

import type { FirestoreInfraError } from "./errors.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Map of card name → role entries */
export type CardRoleMap = ReadonlyMap<string, readonly CardRoleEntry[]>;

/** Error from classification operations */
export interface ClassifierError {
  readonly _tag: "ClassifierError";
  readonly cause: unknown;
  readonly message: string;
}

export type CardClassifierError = ClassifierError | FirestoreInfraError;

// ---------------------------------------------------------------------------
// Service Interface
// ---------------------------------------------------------------------------

export interface CardClassifier {
  /**
   * Get role classifications for a list of card names.
   * Returns cached results where available, classifies on miss.
   */
  readonly getClassifications: (
    cardNames: readonly string[],
  ) => Effect.Effect<CardRoleMap, CardClassifierError>;

  /**
   * Get classifications from cache only (no LLM calls).
   * Returns what's available + list of unclassified card names.
   */
  readonly getCachedClassifications: (
    cardNames: readonly string[],
  ) => Effect.Effect<
    { readonly classified: CardRoleMap; readonly unclassified: readonly string[] },
    FirestoreInfraError
  >;
}

// ---------------------------------------------------------------------------
// Tag
// ---------------------------------------------------------------------------

export const CardClassifier = Context.GenericTag<CardClassifier>(
  "@pokedojo/CardClassifier",
);
