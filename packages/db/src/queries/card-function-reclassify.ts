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

/** Outcome of a reclassification pass — processed count plus the doc IDs that failed. */
export interface ReclassifyResult {
  readonly failed: readonly string[];
  readonly processed: number;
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

/** Reclassify the Standard pool; returns the number of cards processed plus any that failed. */
export function reclassifyStandardPool(
  store: ReclassifyStore,
  classifier: CardFunctionClassifier,
  opts?: ReclassifyOptions,
): Effect.Effect<ReclassifyResult, BulkReclassifyError> {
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
    // A stale cursor (a docId no longer in the Standard pool) has indexOf -1,
    // which makes `start` 0 — a safe fallback to a fresh run.
    const start = resume && cursor !== null ? cardIds.indexOf(cursor) + 1 : 0;
    const remaining = cardIds.slice(Math.max(0, start)).slice(0, limit);

    let processed = 0;
    const failed: string[] = [];
    for (let i = 0; i < remaining.length; i += concurrency) {
      const batch = remaining.slice(i, i + concurrency);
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
      const last = batch[batch.length - 1];
      if (last !== undefined) yield* store.writeCursor(last);
    }

    return { failed, processed };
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
