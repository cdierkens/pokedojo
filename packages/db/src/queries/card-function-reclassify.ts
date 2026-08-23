import type { CardFunctionEntry } from "@pokedojo/types";

import { Data, Effect } from "effect";

import type { CardFunctionClassifier } from "./card-function-classifier.js";

import { MANUAL_FUNCTION_SEED } from "../seed/card-functions-manual.js";

/**
 * Bulk reclassification of the Standard card pool.
 *
 * Upserts the manual ground-truth seed, then reclassifies every Standard card
 * with the corrected prompt in bounded-concurrency batches, persisting a cursor
 * so an interrupted run resumes rather than restarts. `CardFunctionClassifier`
 * already skips `manual`/`seed` docs, so the seed is never overwritten.
 */

export interface ReclassifyOptions {
  readonly concurrency?: number;
  readonly limit?: number;
  /** When true, resume from the persisted cursor; otherwise start from the beginning. */
  readonly resume?: boolean;
}

/** Minimal Firestore seam so the orchestration is testable without real Firestore. */
export interface ReclassifyStore {
  readonly listStandardCardIds: () => Effect.Effect<readonly string[], BulkReclassifyError>;
  readonly readCursor: () => Effect.Effect<null | string, BulkReclassifyError>;
  readonly upsertSeed: (docId: string, doc: Record<string, unknown>) => Effect.Effect<void, BulkReclassifyError>;
  readonly writeCursor: (docId: string) => Effect.Effect<void, BulkReclassifyError>;
}

export class BulkReclassifyError extends Data.TaggedError("BulkReclassifyError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

/** Reclassify the Standard pool; returns the number of cards processed. */
export function reclassifyStandardPool(
  store: ReclassifyStore,
  classifier: CardFunctionClassifier,
  opts?: ReclassifyOptions,
): Effect.Effect<number, BulkReclassifyError> {
  const concurrency = opts?.concurrency ?? 8;
  const limit = opts?.limit ?? Number.POSITIVE_INFINITY;
  const resume = opts?.resume === true;

  return Effect.gen(function* () {
    yield* Effect.all(
      [...MANUAL_FUNCTION_SEED].map(([docId, seed]) => store.upsertSeed(docId, buildSeedDoc(docId, seed.entries))),
      { concurrency },
    );

    const cardIds = yield* store.listStandardCardIds();
    const cursor = yield* store.readCursor();
    const start = resume && cursor !== null ? cardIds.indexOf(cursor) + 1 : 0;
    const remaining = cardIds.slice(Math.max(0, start)).slice(0, limit);

    let done = 0;
    for (let i = 0; i < remaining.length; i += concurrency) {
      const batch = remaining.slice(i, i + concurrency);
      yield* Effect.all(
        batch.map((id) => classifier.reclassify(id).pipe(Effect.either)),
        { concurrency },
      );
      const last = batch[batch.length - 1];
      if (last !== undefined) yield* store.writeCursor(last);
      done += batch.length;
    }

    return done;
  });
}

// Stable provenance timestamp for the manual seed — it is ground truth, not a
// freshly-classified doc, so re-upserting must not churn `classifiedAt`.
const SEED_CLASSIFIED_AT = "2026-08-22T00:00:00.000Z";

function buildSeedDoc(docId: string, entries: readonly CardFunctionEntry[]): Record<string, unknown> {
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
