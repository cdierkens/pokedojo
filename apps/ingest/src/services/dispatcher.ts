import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import { BatchLoader } from "@pokedojo/ingest-framework/src/batch-loader.js";
import { Context, Effect } from "effect";

import { EnqueueError } from "../errors.js";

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

// --- Local stub (used when Cloud Tasks env vars are missing) ---

export const makeLocalDispatcher = Dispatcher.of({
  dispatch: (_source, _runId, units) =>
    Effect.gen(function* () {
      yield* Effect.logWarning(
        `Local dispatcher stub: ${units.length} units would be dispatched. Set CLOUD_TASKS_QUEUE_PATH to enable Cloud Tasks.`
      );
      return { dispatched: 0, errors: ["Local dispatch not supported — configure Cloud Tasks"], failed: units.length } satisfies DispatchResult;
    }),
});
