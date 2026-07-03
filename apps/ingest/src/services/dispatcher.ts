import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import { BatchLoader } from "@pokedojo/ingest-framework/src/batch-loader.js";
import { Context, Effect } from "effect";

import { EnqueueError } from "../errors.js";

// --- Types ---

export interface DispatchResult {
  readonly dispatched: number;
  readonly errors: readonly string[];
  readonly failed: number;
  readonly failedUnitIds: readonly string[];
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

// --- Local inline dispatcher (executes work via localhost HTTP) ---

export const makeLocalDispatcher = Dispatcher.of({
  dispatch: (source, runId, units) =>
    Effect.gen(function* () {
      const port = process.env.PORT ?? "8080";
      const baseUrl = `http://localhost:${port}/work`;

      let dispatched = 0;
      let failed = 0;
      const errors: string[] = [];
      const failedUnitIds: string[] = [];

      yield* Effect.logInfo(
        `[${source}] Local dispatch: processing ${units.length} units inline`
      );

      for (const unit of units) {
        const result = yield* Effect.tryPromise({
          catch: (cause) => new EnqueueError({
            message: `Local work call failed for ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
          }),
          try: async () => {
            const res = await fetch(baseUrl, {
              body: JSON.stringify({ runId, source, unit: { id: unit.id, metadata: unit.metadata } }),
              headers: { "Content-Type": "application/json" },
              method: "POST",
            });
            const body: Record<string, unknown> = await res.json();
            return { body, status: res.status };
          },
        });

        if (result.status === 200 && result.body.status === "succeeded") {
          dispatched++;
        } else {
          failed++;
          failedUnitIds.push(unit.id);
          const errMsg = typeof result.body.error === "string" ? result.body.error : `HTTP ${result.status}`;
          errors.push(`${unit.id}: ${errMsg}`);
          yield* Effect.logWarning(`[${source}] Unit ${unit.id} failed: ${errMsg}`);
        }
      }

      yield* Effect.logInfo(
        `[${source}] Local dispatch complete: ${dispatched} succeeded, ${failed} failed`
      );

      return { dispatched, errors, failed, failedUnitIds } satisfies DispatchResult;
    }),
});
