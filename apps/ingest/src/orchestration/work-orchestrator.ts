import { Effect, Context, Layer } from "effect";
import {
  RunTracker,
  type TrackerError,
  type UnknownSourceError,
  type WorkUnit,
  type WorkResult as FrameworkWorkResult,
  TransientWorkError,
  WorkError,
} from "@pokedojo/ingest-framework";
import { SourceRegistry } from "../sources/registry.js";

/**
 * Work orchestration result.
 */
export interface WorkResult {
  unitId: string;
  status: "succeeded" | "failed" | "already_processed";
  rowsWritten?: number;
  error?: string;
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
          const claimResult = yield* runTracker.claimUnit(runId, unitId);

          // Already processed (terminal or processing by another worker)
          if (claimResult.outcome !== "claimed") {
            return {
              unitId,
              status: "already_processed" as const,
            };
          }

          // Execute work - Source.work takes (unit, ctx) as two args
          const unit: WorkUnit = { id: unitId, metadata };
          const workContext = { runId, source };
          const workResultOrError = yield* Effect.either(
            sourceImpl.work(unit, workContext)
          );

          // Handle work result
          if (workResultOrError._tag === "Left") {
            const error: WorkError = workResultOrError.left;

            // Transient error → throw (handler returns 500, Cloud Tasks retries)
            if (error instanceof TransientWorkError) {
              return yield* Effect.fail(error);
            }

            // Permanent error → transition to failed, return 200
            const transition = yield* runTracker.transitionUnit(runId, unitId, {
              status: "failed",
              error: error.message,
            });

            // If run complete, compute watermark
            if (transition.isComplete) {
              const run = yield* runTracker.getLastCompletedRun(source);
              if (run && sourceImpl.computeWatermark) {
                const watermark = yield* sourceImpl.computeWatermark({
                  params: run.params || {},
                  run,
                });
                yield* runTracker.markRunComplete(run.id, watermark);
              }
            }

            return {
              unitId,
              status: "failed" as const,
              error: error.message,
            };
          }

          // Success → transition to succeeded
          const workResult: FrameworkWorkResult = workResultOrError.right;
          const transition = yield* runTracker.transitionUnit(runId, unitId, {
            status: "succeeded",
            rowsWritten: workResult.rowsWritten,
          });

          // If run complete, compute watermark
          if (transition.isComplete) {
            const run = yield* runTracker.getLastCompletedRun(source);
            if (run && sourceImpl.computeWatermark) {
              const watermark = yield* sourceImpl.computeWatermark({
                params: run.params || {},
                run,
              });
              yield* runTracker.markRunComplete(run.id, watermark);
            }
          }

          return {
            unitId,
            status: "succeeded" as const,
            rowsWritten: workResult.rowsWritten,
          };
        }),
    };
  })
);
