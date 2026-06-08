import type { Source } from "@pokedojo/ingest-framework/src/source.js";

import {
  BatchLoader,
  type DiscoverError,
  RunTracker,
  type SourceMutexError,
  type TrackerError,
  type UnknownSourceError,
} from "@pokedojo/ingest-framework";
import { Context, Effect, Layer } from "effect";

import { Dispatcher, type DispatchResult as DispatcherResult } from "../services/dispatcher.js";
import { SourceRegistry } from "../sources/registry.js";

/**
 * Dispatch orchestration result.
 */
export interface DispatchResult {
  discovered: number;
  dispatched: number;
  failed: number;
  runId: string;
}

/**
 * Orchestrates the dispatch phase:
 * - Create run atomically (or fail with mutex error)
 * - Discover work units from source
 * - Create unit records in Firestore
 * - Enqueue Cloud Tasks
 * - Update run with totalDispatched
 * - Handle zero discovered → immediate completion
 * - Handle enqueue failures → mark units failed
 */
export class DispatchOrchestrator extends Context.Tag("DispatchOrchestrator")<
  DispatchOrchestrator,
  {
    readonly dispatch: (
      source: string,
      params: Record<string, unknown>
    ) => Effect.Effect<
      DispatchResult,
      DiscoverError | SourceMutexError | TrackerError | UnknownSourceError,
      BatchLoader
    >;
  }
>() {}

/**
 * Effect Layer for DispatchOrchestrator.
 */
export const DispatchOrchestratorLive = Layer.effect(
  DispatchOrchestrator,
  Effect.gen(function* () {
    const runTracker = yield* RunTracker;
    const registry = yield* SourceRegistry;
    const dispatcher = yield* Dispatcher;

    return {
      dispatch: (source: string, params: Record<string, unknown>) =>
        Effect.gen(function* () {
          // Get source implementation
          const sourceImpl = yield* registry.get(source);

          // Create run atomically (throws SourceMutexError if active run exists)
          const run = yield* runTracker.startRunAtomic(source, params).pipe(
            Effect.tap((r) => Effect.annotateCurrentSpan("dispatch.runId", r.id)),
            Effect.withSpan("dispatch.startRun", { attributes: { source } })
          );

          // Crash-safe dispatch: if anything after run creation fails or the
          // fiber is interrupted, mark the run as failed to prevent orphaned
          // mutex locks. Uses Effect.onError so success path is unaffected.
          const result = yield* executeDispatch(
            run.id, source, params, sourceImpl, runTracker, dispatcher
          ).pipe(
            Effect.onError(() =>
              runTracker.failRun(run.id, ["Dispatch fiber crashed before completion"]).pipe(
                Effect.tap(() => Effect.logWarning(`Cleaned up orphaned run ${run.id}`)),
                Effect.ignore
              )
            )
          );

          return result;
        }),
    };
  })
);

/**
 * Executes the dispatch body after a run has been created.
 * Extracted so Effect.onError can wrap it for crash-safe cleanup.
 */
function executeDispatch(
  runId: string,
  source: string,
  params: Record<string, unknown>,
  sourceImpl: Source,
  runTracker: Context.Tag.Service<typeof RunTracker>,
  dispatcher: Context.Tag.Service<typeof Dispatcher>,
): Effect.Effect<DispatchResult, DiscoverError | TrackerError, BatchLoader> {
  return Effect.gen(function* () {
    // Discover work units
    const lastCompletedRun = yield* runTracker.getLastCompletedRun(source);

    const discoverContext = {
      lastRun: lastCompletedRun,
      params,
    };
    const units = yield* sourceImpl.discover(discoverContext).pipe(
      Effect.tap((u) =>
        Effect.all([
          Effect.annotateCurrentSpan("discover.count", u.length),
          Effect.annotateCurrentSpan("discover.lastRunId", lastCompletedRun?.id ?? "none"),
          Effect.annotateCurrentSpan("discover.hasWatermark", Boolean(lastCompletedRun?.watermark)),
        ])
      ),
      Effect.withSpan("dispatch.discover", { attributes: { source } })
    );

    // Store discovery metadata on run (for computeWatermark at completion)
    if (sourceImpl.getDiscoveryMetadata) {
      yield* runTracker.setRunMetadata(runId, sourceImpl.getDiscoveryMetadata());
    }

    // Zero units → immediate completion (preserve previous watermark)
    if (units.length === 0) {
      yield* runTracker.markRunComplete(runId, lastCompletedRun?.watermark);
      return {
        discovered: 0,
        dispatched: 0,
        failed: 0,
        runId,
      };
    }

    // Create unit records in Firestore
    yield* runTracker.createUnits(runId, units);

    // Set totalDispatched BEFORE dispatching so completion detection works
    // in local mode (where units are processed inline/synchronously)
    yield* runTracker.setTotalDispatched(runId, units.length);

    // Dispatch to Cloud Tasks (takes array) - requires BatchLoader
    const dispatchResult = yield* Effect.either(
      dispatcher.dispatch(source, runId, units).pipe(
        Effect.tap((r) =>
          Effect.all([
            Effect.annotateCurrentSpan("enqueue.dispatched", r.dispatched),
            Effect.annotateCurrentSpan("enqueue.failed", r.failed),
          ])
        ),
        Effect.withSpan("dispatch.enqueue", {
          attributes: { count: units.length, runId, source },
        })
      )
    );

    if (dispatchResult._tag === "Left") {
      // Total dispatch failure
      yield* runTracker.markEnqueueFailures(
        runId,
        units.map((u) => u.id)
      );
      yield* runTracker.setTotalDispatched(runId, 0);
      yield* runTracker.markRunComplete(runId);
      return {
        discovered: units.length,
        dispatched: 0,
        failed: units.length,
        runId,
      };
    }

    const result: DispatcherResult = dispatchResult.right;

    // Mark failed units as terminal (partial failures)
    if (result.failed > 0 && result.errors.length > 0) {
      const failedUnitIds = units
        .slice(result.dispatched, result.dispatched + result.failed)
        .map((u) => u.id);
      yield* runTracker.markEnqueueFailures(runId, failedUnitIds);
    }

    // Correct totalDispatched if some failed to enqueue
    if (result.dispatched !== units.length) {
      yield* runTracker.setTotalDispatched(runId, result.dispatched);
    }

    // Transition from "dispatching" to "dispatched" — releases the dispatch mutex
    yield* runTracker.markRunDispatched(runId);

    // Check if run is already complete:
    // - All units failed to enqueue, OR
    // - In local mode, units completed inline before we get here
    if (result.dispatched === 0 && result.failed > 0) {
      yield* runTracker.markRunComplete(runId);
    } else {
      // Re-check completion: in local mode, all dispatched units may have
      // already finished inline. Now that totalDispatched is correct, verify.
      const currentRun = yield* runTracker.getActiveRun(source);
      if (currentRun?.id === runId) {
        const total = result.dispatched;
        const done = currentRun.itemsProcessed + currentRun.itemsFailed;
        if (total > 0 && done >= total) {
          yield* runTracker.markRunComplete(runId);
        }
      }
    }

    return {
      discovered: units.length,
      dispatched: result.dispatched,
      failed: result.failed,
      runId,
    };
  });
}
