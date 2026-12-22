import {
  type WorkResult as FrameworkWorkResult,
  RunCompletion,
  RunStore,
  type Source,
  type TrackerError,
  TransientWorkError,
  UnitTracker,
  type UnknownSourceError,
  WorkError,
  type WorkUnit,
} from "@pokedojo/ingest-framework";
import { Context, Effect, Layer } from "effect";

import { SourceRegistry } from "../sources/registry.js";

export interface WorkResult {
  error?: string;
  rowsWritten?: number;
  status: "already_processed" | "failed" | "succeeded";
  unitId: string;
}

export class WorkOrchestrator extends Context.Tag("WorkOrchestrator")<
  WorkOrchestrator,
  {
    readonly work: (
      source: string,
      runId: string,
      unitId: string,
      metadata: Record<string, unknown>,
      options?: { readonly isLastAttempt?: boolean }
    ) => Effect.Effect<WorkResult, TrackerError | UnknownSourceError | WorkError>;
  }
>() {}

export function computeWatermarkForRun(
  source: Source,
  runId: string,
  runStore: Context.Tag.Service<typeof RunStore>
): Effect.Effect<Record<string, unknown> | undefined, TrackerError> {
  if (!source.computeWatermark) return Effect.succeed(undefined);

  return Effect.gen(function* () {
    const run = yield* runStore.getRun(runId);
    if (!run) return undefined;
    const succeededIds = yield* runStore.listSucceededUnitIds(runId);
    const previousRun = yield* runStore.getLastCompletedRunWithWatermark(run.source);
    const previousWatermark =
      previousRun != null && previousRun.id !== runId
        ? previousRun.watermark
        : undefined;
    return yield* source.computeWatermark!({
      params: run.params ?? {},
      previousWatermark,
      run,
      succeededIds,
    });
  });
}

export const WorkOrchestratorLive = Layer.effect(
  WorkOrchestrator,
  Effect.gen(function* () {
    const registry = yield* SourceRegistry;
    const runCompletion = yield* RunCompletion;
    const runStore = yield* RunStore;
    const unitTracker = yield* UnitTracker;

    return {
      work: (
        source: string,
        runId: string,
        unitId: string,
        metadata: Record<string, unknown>,
        options?: { readonly isLastAttempt?: boolean }
      ) =>
        Effect.gen(function* () {
          const sourceImpl = yield* registry.get(source);

          const claimResult = yield* unitTracker.claimUnit(runId, unitId).pipe(
            Effect.tap((r) => Effect.annotateCurrentSpan("claim.outcome", r.outcome)),
            Effect.withSpan("work.claim", { attributes: { runId, source, unitId } })
          );

          if (claimResult.outcome === "run_terminal") {
            yield* Effect.logInfo("Skipping unit — parent run is terminal");
            return {
              status: "already_processed" as const,
              unitId,
            };
          }

          if (claimResult.outcome !== "claimed") {
            return {
              status: "already_processed" as const,
              unitId,
            };
          }

          const unit: WorkUnit = { id: unitId, metadata };
          const workContext = { runId, source };
          const workResultOrError = yield* Effect.either(
            sourceImpl.work(unit, workContext).pipe(
              Effect.tap((r) => Effect.annotateCurrentSpan("work.rowsWritten", r.rowsWritten ?? 0)),
              Effect.withSpan("work.source", { attributes: { source, unitId } })
            )
          );

          if (workResultOrError._tag === "Left") {
            const error = workResultOrError.left;
            const errorMsg = error.message;

            // On the last Cloud Tasks attempt, treat transient errors as permanent
            // so the unit is properly transitioned to "failed" instead of being
            // silently dropped when retries are exhausted.
            if (error instanceof TransientWorkError && !options?.isLastAttempt) {
              return yield* Effect.fail(error);
            }

            const errorMessage = error instanceof TransientWorkError
              ? `${errorMsg} (retries exhausted)`
              : errorMsg;

            const transition = yield* unitTracker.transitionUnit(runId, unitId, {
              error: errorMessage,
              status: "failed",
            }).pipe(
              Effect.tap((t) => Effect.annotateCurrentSpan("transition.isComplete", t.isComplete)),
              Effect.withSpan("work.transition", { attributes: { status: "failed" } })
            );

            if (transition.isComplete) {
              const watermark = yield* computeWatermarkForRun(sourceImpl, runId, runStore);
              yield* runCompletion.markRunComplete(runId, watermark);
            }

            return {
              error: errorMessage,
              status: "failed" as const,
              unitId,
            };
          }

          const workResult: FrameworkWorkResult = workResultOrError.right;

          const transition = yield* unitTracker.transitionUnit(runId, unitId, {
            rowsWritten: workResult.rowsWritten,
            status: "succeeded",
          }).pipe(
            Effect.tap((t) => Effect.annotateCurrentSpan("transition.isComplete", t.isComplete)),
            Effect.withSpan("work.transition", { attributes: { status: "succeeded" } })
          );

          if (transition.isComplete) {
            const watermark = yield* computeWatermarkForRun(sourceImpl, runId, runStore);
            yield* runCompletion.markRunComplete(runId, watermark);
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
