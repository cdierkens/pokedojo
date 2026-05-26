import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import { BatchLoader } from "@pokedojo/ingest-framework/src/batch-loader.js";
import { Context, Effect, Either } from "effect";

import { EnqueueError } from "../errors.js";
import { fetchAndLoad } from "./card-sync.js";

// --- Types ---

export interface DispatchResult {
  readonly dispatched: number;
  readonly errors: readonly string[];
  readonly failed: number;
}

// --- Service Tag ---

export class Dispatcher extends Context.Tag("Dispatcher")<
  Dispatcher,
  {
    readonly dispatch: (
      source: string,
      runId: string,
      units: readonly WorkUnit[]
    ) => Effect.Effect<DispatchResult, EnqueueError, BatchLoader>;
  }
>() {}

// --- Local implementation (inline execution) ---
// Calls fetchAndLoad inline with concurrency. BatchLoader provided by layer stack.

export const makeLocalDispatcher = Dispatcher.of({
  dispatch: (source, _runId, units) =>
    Effect.gen(function* () {
      const errors: string[] = [];
      let dispatched = 0;
      let failed = 0;

      const results = yield* Effect.forEach(
        units,
        (unit) => Effect.either(fetchAndLoad(unit)),
        { concurrency: 5 }
      );

      for (const result of results) {
        if (Either.isRight(result)) {
          dispatched++;
        } else {
          failed++;
          const err = result.left;
          errors.push(`${err._tag}: ${err.message}`);
        }
      }

      yield* Effect.log(
        `[${source}] Local dispatch complete: ${dispatched} succeeded, ${failed} failed`
      );

      return { dispatched, errors, failed } satisfies DispatchResult;
    }),
});
