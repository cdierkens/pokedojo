/**
 * InMemorySink — a PipelineSink that captures outputs in memory.
 *
 * Useful for:
 * - Unit tests that verify pipeline output without Firestore mocks
 * - Dry-run mode with output inspection
 * - Integration tests that check sink was called correctly
 */
import { Effect } from "effect";

import type { PipelineSink, SinkContext, SinkResult } from "./types.js";

export interface InMemorySinkCapture {
  readonly ctx: SinkContext;
  readonly outputs: readonly unknown[];
}

export interface InMemorySinkInstance extends PipelineSink {
  /** All captured write calls */
  readonly captures: readonly InMemorySinkCapture[];
  /** Reset captured data */
  readonly reset: () => void;
  /** Total documents "written" across all calls */
  readonly totalWritten: number;
}

/**
 * Create an in-memory sink for testing.
 *
 * @param collection - Collection name to report in SinkResult (default: "in-memory")
 */
export function createInMemorySink(collection = "in-memory"): InMemorySinkInstance {
  const captures: InMemorySinkCapture[] = [];

  return {
    get captures() {
      return captures;
    },
    reset: () => {
      captures.length = 0;
    },
    get totalWritten() {
      return captures.reduce((sum, c) => sum + c.outputs.length, 0);
    },
    write: (outputs: readonly unknown[], ctx: SinkContext): Effect.Effect<SinkResult, never> => {
      captures.push({ ctx, outputs });
      return Effect.succeed({ collection, documentsWritten: outputs.length });
    },
  };
}
