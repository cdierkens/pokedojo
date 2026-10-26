import type { Ruleset } from "@pokedojo/logic";
import type { CardFunctionEntry } from "@pokedojo/types";

import { POPULATED_RULESETS, RulesetNotPopulatedError } from "@pokedojo/logic";
import { Data, Effect } from "effect";

import type { CardFunctionClassifier } from "./card-function-classifier.js";

import { MANUAL_FUNCTION_SEED } from "../seed/card-functions-manual.js";

/**
 * Force reclassification of a ruleset's legal card pool.
 *
 * Upserts the manual ground-truth seed, then reclassifies every legal card
 * with the current prompt in bounded-concurrency batches. This is the
 * *force* path — the incremental indexer (`card-function-indexer`) only
 * fills gaps. `CardFunctionClassifier` skips `manual`/`seed` docs, so the
 * seed is never overwritten.
 */

export interface ReclassifyOptions {
  readonly concurrency?: number;
  readonly limit?: number;
  readonly onlyEmpty?: boolean;
}

/** Outcome of a reclassification pass — processed count plus the doc IDs that failed. */
export interface ReclassifyResult {
  readonly failed: readonly string[];
  readonly processed: number;
}

/** Minimal Firestore seam so the orchestration is testable without real Firestore. */
export interface ReclassifyStore {
  readonly listEmptyLegalCardIds: (ruleset: Ruleset) => Effect.Effect<readonly string[], BulkReclassifyError>;
  readonly listLegalCardIds: (ruleset: Ruleset) => Effect.Effect<readonly string[], BulkReclassifyError>;
  readonly upsertSeed: (docId: string, doc: Record<string, unknown>) => Effect.Effect<void, BulkReclassifyError>;
}

export class BulkReclassifyError extends Data.TaggedError("BulkReclassifyError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export function reclassifyPool(
  ruleset: Ruleset,
  store: ReclassifyStore,
  classifier: CardFunctionClassifier,
  opts?: ReclassifyOptions,
): Effect.Effect<ReclassifyResult, BulkReclassifyError | RulesetNotPopulatedError> {
  const concurrency = opts?.concurrency ?? 8;
  const limit = opts?.limit ?? Number.POSITIVE_INFINITY;

  return Effect.gen(function* () {
    if (!POPULATED_RULESETS.has(ruleset)) return yield* new RulesetNotPopulatedError({ ruleset });

    yield* Effect.all(
      [...MANUAL_FUNCTION_SEED].map(([docId, seed]) => store.upsertSeed(docId, buildSeedDoc(docId, seed.entries))),
      { concurrency },
    );

    const cardPool = yield* (opts?.onlyEmpty === true
      ? store.listEmptyLegalCardIds(ruleset)
      : store.listLegalCardIds(ruleset));
    const cardIds = cardPool.slice(0, limit);

    let processed = 0;
    const failed: string[] = [];
    for (let i = 0; i < cardIds.length; i += concurrency) {
      const batch = cardIds.slice(i, i + concurrency);
      const results = yield* Effect.all(
        batch.map((id) => classifier.reclassify(id).pipe(Effect.either)),
        { concurrency },
      );
      for (let j = 0; j < batch.length; j++) {
        const id = batch[j];
        const res = results[j];
        if (id !== undefined && res?._tag === "Left") failed.push(id);
      }
      processed += batch.length;
    }

    return { failed, processed };
  });
}

// Stable provenance timestamp for the manual seed — it is ground truth, not a
// freshly-classified doc, so re-upserting must not churn `classifiedAt`.
const SEED_CLASSIFIED_AT = "2026-08-22T00:00:00.000Z";

export function buildSeedDoc(docId: string, entries: readonly CardFunctionEntry[]): Record<string, unknown> {
  return {
    cardId: docId,
    classifiedAt: SEED_CLASSIFIED_AT,
    classifiedBy: "manual",
    entries: entries.map((e) => ({
      confidence: e.confidence,
      function: e.function,
      primary: e.primary,
      scope: e.scope,
      source: e.source,
      strength: e.strength,
      target: e.target,
    })),
    functions: [...new Set(entries.map((e) => e.function))],
  };
}
