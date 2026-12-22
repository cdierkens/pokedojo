import type { IngestRun } from "@pokedojo/ingest-framework";
import type { Source } from "@pokedojo/ingest-framework/src/source.js";

import {
  BatchLoader,
  type DiscoverError,
  RunCompletion,
  RunStore,
  SourceMutex,
  type SourceMutexError,
  type TrackerError,
  UnitTracker,
  type UnknownSourceError,
} from "@pokedojo/ingest-framework";
import { classifySourceOutput, getSourceHealthConfig, RECENT_RUNS_LIMIT } from "@pokedojo/types";
import { Cause, Context, Effect, Layer } from "effect";

import { Dispatcher, type DispatchResult as DispatcherResult } from "../services/dispatcher.js";
import { SourceRegistry } from "../sources/registry.js";
import { computeWatermarkForRun } from "./work-orchestrator.js";

export interface DispatchResult {
  discovered: number;
  dispatched: number;
  failed: number;
  runId: string;
}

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

/** Render a failure `Cause` into a concise message (prefer typed failures over defects). */
function describeCause(cause: Cause.Cause<unknown>): string {
  const failures = Array.from(Cause.failures(cause));
  if (failures.length > 0) return failures.map(describeError).join("; ");
  const defects = Array.from(Cause.defects(cause));
  if (defects.length > 0) {
    return defects.map((d) => (d instanceof Error ? `${d.name}: ${d.message}` : String(d))).join("; ");
  }
  return Cause.pretty(cause);
}

/** Render one failure value into a human-readable string for the run's errors. */
function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  if (error !== null && typeof error === "object") {
    let tag = "";
    if ("_tag" in error) tag = String(error._tag);
    let message = "";
    if ("message" in error && typeof error.message === "string") message = error.message;
    if (tag !== "") return message !== "" ? `${tag}: ${message}` : tag;
    return JSON.stringify(error);
  }
  return String(error);
}

export const DispatchOrchestratorLive = Layer.effect(
  DispatchOrchestrator,
  Effect.gen(function* () {
    const dispatcher = yield* Dispatcher;
    const registry = yield* SourceRegistry;
    const runCompletion = yield* RunCompletion;
    const runStore = yield* RunStore;
    const sourceMutex = yield* SourceMutex;
    const unitTracker = yield* UnitTracker;

    return {
      dispatch: (source: string, params: Record<string, unknown>) =>
        Effect.gen(function* () {
          const sourceImpl = yield* registry.get(source);

          const run = yield* sourceMutex.startRunAtomic(source, params).pipe(
            Effect.tap((r) => Effect.annotateCurrentSpan("dispatch.runId", r.id)),
            Effect.withSpan("dispatch.startRun", { attributes: { source } })
          );

          const result = yield* executeDispatch(
            run.id,
            source,
            params,
            sourceImpl,
            dispatcher,
            runCompletion,
            runStore,
            sourceMutex,
            unitTracker
          ).pipe(
            Effect.onError((cause) =>
              sourceMutex.failRun(run.id, [describeCause(cause)]).pipe(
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

function executeDispatch(
  runId: string,
  source: string,
  params: Record<string, unknown>,
  sourceImpl: Source,
  dispatcher: Context.Tag.Service<typeof Dispatcher>,
  runCompletion: Context.Tag.Service<typeof RunCompletion>,
  runStore: Context.Tag.Service<typeof RunStore>,
  sourceMutex: Context.Tag.Service<typeof SourceMutex>,
  unitTracker: Context.Tag.Service<typeof UnitTracker>,
): Effect.Effect<DispatchResult, DiscoverError | TrackerError, BatchLoader> {
  return Effect.gen(function* () {
    const lastCompletedRun = yield* runStore.getLastCompletedRun(source);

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

    if (sourceImpl.getDiscoveryMetadata) {
      yield* runStore.setRunMetadata(runId, sourceImpl.getDiscoveryMetadata());
    }

    if (units.length === 0) {
      yield* runCompletion.markRunComplete(runId, lastCompletedRun?.watermark);
      const recentRuns = yield* Effect.either(
        runStore.getRecentRuns(source, RECENT_RUNS_LIMIT),
      );
      if (recentRuns._tag === "Left") {
        yield* Effect.logWarning("Zero-output check skipped").pipe(
          Effect.annotateLogs({
            error: String(recentRuns.left),
            source,
          }),
        );
      } else {
        yield* logZeroOutputIfNeeded(source, recentRuns.right);
      }
      return {
        discovered: 0,
        dispatched: 0,
        failed: 0,
        runId,
      };
    }

    // Deduplicate units by ID — discovery can find the same deck/item across
    // multiple tournaments. Firestore docs are keyed by unit.id so duplicates
    // silently overwrite, but totalDispatched must reflect unique count.
    const uniqueUnits = [...new Map(units.map((u) => [u.id, u])).values()];

    yield* unitTracker.createUnits(runId, uniqueUnits);
    yield* runStore.setTotalDispatched(runId, uniqueUnits.length);

    const dispatchResult = yield* Effect.either(
      dispatcher.dispatch(source, runId, uniqueUnits).pipe(
        Effect.tap((r) =>
          Effect.all([
            Effect.annotateCurrentSpan("enqueue.dispatched", r.dispatched),
            Effect.annotateCurrentSpan("enqueue.failed", r.failed),
          ])
        ),
        Effect.withSpan("dispatch.enqueue", {
          attributes: { count: uniqueUnits.length, runId, source },
        })
      )
    );

    if (dispatchResult._tag === "Left") {
      yield* unitTracker.markEnqueueFailures(
        runId,
        uniqueUnits.map((u) => u.id)
      );
      yield* runStore.setTotalDispatched(runId, 0);
      yield* runCompletion.markRunComplete(runId);
      return {
        discovered: units.length,
        dispatched: 0,
        failed: uniqueUnits.length,
        runId,
      };
    }

    const result: DispatcherResult = dispatchResult.right;

    if (result.failed > 0 && result.failedUnitIds.length > 0) {
      yield* unitTracker.markEnqueueFailures(runId, result.failedUnitIds);
    }

    if (result.dispatched !== uniqueUnits.length) {
      yield* runStore.setTotalDispatched(runId, result.dispatched);
    }

    yield* runStore.markRunDispatched(runId);

    if (result.dispatched === 0 && result.failed > 0) {
      const watermark = yield* computeWatermarkForRun(sourceImpl, runId, runStore);
      yield* runCompletion.markRunComplete(runId, watermark);
    } else {
      const currentRun = yield* sourceMutex.getActiveRun(source);
      if (currentRun?.id === runId) {
        const total = result.dispatched;
        const done = currentRun.itemsProcessed + currentRun.itemsFailed;
        if (total > 0 && done >= total) {
          const watermark = yield* computeWatermarkForRun(sourceImpl, runId, runStore);
          yield* runCompletion.markRunComplete(runId, watermark);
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

/** Emit an alertable structured warning when a required-output source stays empty. */
function logZeroOutputIfNeeded(source: string, recentRuns: readonly IngestRun[]): Effect.Effect<void> {
  const config = getSourceHealthConfig(source);
  const output = classifySourceOutput({
    cadence: config.cadence,
    now: new Date(),
    outputCadence: config.outputCadence,
    outputPolicy: config.outputPolicy,
    recentRuns,
  });
  if (output.state !== "zero-output") return Effect.void;
  return Effect.logWarning("Source completed with zero output").pipe(
    Effect.annotateLogs({
      consecutiveZeroRuns: output.consecutiveZeroRuns,
      lastOutputAt: output.lastOutputAt ?? "never",
      source,
    }),
  );
}
