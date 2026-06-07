import {
  type WorkResult as FrameworkWorkResult,
  RunTracker,
  type Source,
  type TrackerError,
  TransientWorkError,
  type UnknownSourceError,
  WorkError,
  type WorkUnit,
} from "@pokedojo/ingest-framework";
import { Context, Effect, Layer } from "effect";

import { SourceRegistry } from "../sources/registry.js";

// --- Helpers ---

/**
 * Work orchestration result.
 */
export interface WorkResult {
  error?: string;
  rowsWritten?: number;
  status: "already_processed" | "failed" | "succeeded";
  unitId: string;
}

/**
 * Orchestrates the work phase:
 * - Claim unit atomically (or return already-processed)
 * - Execute source.work()
 * - On success → transition to succeeded
 * - On permanent error → transition to failed, return 200
 * - On transient error → throw (handler returns 500)
 * - Check run completion after transition
 */
export class WorkOrchestrator extends Context.Tag("WorkOrchestrator")<
  WorkOrchestrator,
  {
    readonly work: (
      source: string,
      runId: string,
      unitId: string,
      metadata: Record<string, unknown>
    ) => Effect.Effect<WorkResult, TrackerError | UnknownSourceError | WorkError>;
  }
>() {}

/** Compute watermark for a completed run by reading the run doc and calling source.computeWatermark */
function computeWatermarkForRun(
  source: Source,
  runId: string,
  runTracker: Context.Tag.Service<typeof RunTracker>
): Effect.Effect<Record<string, unknown> | undefined, TrackerError> {
  if (!source.computeWatermark) return Effect.succeed(undefined);

  return Effect.gen(function* () {
    const run = yield* runTracker.getRun(runId);
    if (!run) return undefined;
    return yield* source.computeWatermark!({ params: run.params ?? {}, run });
  });
}

/**
 * Effect Layer for WorkOrchestrator.
 */
export const WorkOrchestratorLive = Layer.effect(
  WorkOrchestrator,
  Effect.gen(function* () {
    const runTracker = yield* RunTracker;
    const registry = yield* SourceRegistry;

    return {
      work: (
        source: string,
        runId: string,
        unitId: string,
        metadata: Record<string, unknown>
      ) =>
        Effect.gen(function* () {
          // Get source implementation
          const sourceImpl = yield* registry.get(source);

          // Claim unit atomically
          const claimResult = yield* runTracker.claimUnit(runId, unitId).pipe(
            Effect.tap((r) => Effect.annotateCurrentSpan("claim.outcome", r.outcome)),
            Effect.withSpan("work.claim", { attributes: { runId, source, unitId } })
          );

          // Already processed (terminal or processing by another worker)
          if (claimResult.outcome !== "claimed") {
            return {
              status: "already_processed" as const,
              unitId,
            };
          }

          // Execute work - Source.work takes (unit, ctx) as two args
          const unit: WorkUnit = { id: unitId, metadata };
          const workContext = { runId, source };
          const workResultOrError = yield* Effect.either(
            sourceImpl.work(unit, workContext).pipe(
              Effect.tap((r) => Effect.annotateCurrentSpan("work.rowsWritten", r.rowsWritten ?? 0)),
              Effect.withSpan("work.source", { attributes: { source, unitId } })
            )
          );

          // Handle work result
          if (workResultOrError._tag === "Left") {
            const error = workResultOrError.left;

            // Transient error → throw (handler returns 500, Cloud Tasks retries)
            if (error instanceof TransientWorkError) {
              return yield* Effect.fail(error);
            }

            // Permanent error → transition to failed, return 200
            const transition = yield* runTracker.transitionUnit(runId, unitId, {
              error: error.message,
              status: "failed",
            }).pipe(
              Effect.tap((t) => Effect.annotateCurrentSpan("transition.isComplete", t.isComplete)),
              Effect.withSpan("work.transition", { attributes: { status: "failed" } })
            );

            // If run complete, compute watermark and mark done
            if (transition.isComplete) {
              const watermark = yield* computeWatermarkForRun(sourceImpl, runId, runTracker);
              yield* runTracker.markRunComplete(runId, watermark);
            }

            return {
              error: error.message,
              status: "failed" as const,
              unitId,
            };
          }

          // Success → transition to succeeded
          const workResult: FrameworkWorkResult = workResultOrError.right;

          const transition = yield* runTracker.transitionUnit(runId, unitId, {
            rowsWritten: workResult.rowsWritten,
            status: "succeeded",
          }).pipe(
            Effect.tap((t) => Effect.annotateCurrentSpan("transition.isComplete", t.isComplete)),
            Effect.withSpan("work.transition", { attributes: { status: "succeeded" } })
          );

          // If run complete, compute watermark and mark done
          if (transition.isComplete) {
            const watermark = yield* computeWatermarkForRun(sourceImpl, runId, runTracker);
            yield* runTracker.markRunComplete(runId, watermark);
          }

          return {
            rowsWritten: workResult.rowsWritten,
            status: "succeeded" as const,
            unitId,
          };
        }),
    };
  })
);
