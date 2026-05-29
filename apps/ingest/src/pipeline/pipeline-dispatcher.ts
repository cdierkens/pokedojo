import {
  type PipelineDispatchParams,
  type PipelineDispatchResult,
  PipelineInputReadError,
  PipelineRunTracker,
  type PipelineTaskPayload,
  RunTracker,
} from "@pokedojo/ingest-framework";
/**
 * PipelineDispatcher — handles the dispatch phase of a distributed pipeline:
 *
 * 1. Resolve pipeline from registry
 * 2. Acquire source mutex (startRunAtomic)
 * 3. Read watermark from last completed run
 * 4. Query BQ for new items
 * 5. Create run + pass-0 units
 * 6. Enqueue Cloud Tasks for pass-0
 */
import { Context, Data, Effect } from "effect";

import type { RawItemRow } from "../bigquery/schema.js";

import { TransformerBQReader } from "../transform/transformer-runner.js";
import { PipelineRegistry } from "./registry.js";

// ---------------------------------------------------------------------------
// Pipeline-specific Cloud Tasks enqueue
// ---------------------------------------------------------------------------

export interface PipelineTaskDispatcher {
  readonly enqueue: (
    payload: PipelineTaskPayload,
  ) => Effect.Effect<void, PipelineEnqueueError>;
}

export class PipelineEnqueueError extends Data.TaggedError("PipelineEnqueueError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly payload: PipelineTaskPayload;
}> {}

export const PipelineTaskDispatcher =
  Context.GenericTag<PipelineTaskDispatcher>("@pokedojo/PipelineTaskDispatcher");

// ---------------------------------------------------------------------------
// Dispatch Logic
// ---------------------------------------------------------------------------

export const dispatchPipeline = (
  pipeline: string,
  params: PipelineDispatchParams = {},
) =>
  Effect.gen(function* () {
    const registry = yield* PipelineRegistry;
    const runTracker = yield* RunTracker;
    const pipelineTracker = yield* PipelineRunTracker;
    const bqReader = yield* TransformerBQReader;
    const taskDispatcher = yield* PipelineTaskDispatcher;

    // 1. Resolve pipeline config
    const resolved = yield* registry.resolve(pipeline);

    // 2. Acquire source mutex
    const run = yield* runTracker.startRunAtomic(`pipeline:${pipeline}`, params);
    const runId = run.id;

    // 3. Read watermark
    const lastCompleted = yield* runTracker.getLastCompletedRun(`pipeline:${pipeline}`);
    const since = params.since ?? (lastCompleted?.watermark
      ? String(lastCompleted.watermark)
      : null);

    yield* Effect.logInfo(
      `[pipeline:${pipeline}] Starting dispatch ${runId}` +
      (since ? ` (since: ${since})` : " (full backfill)"),
    );

    // 4. Query BQ for new items
    const rawItems: readonly RawItemRow[] = yield* Effect.mapError(
      bqReader.queryForPipeline(
        {
          description: resolved.config.description,
          inputQuery: () => resolved.config.inputQuery(params),
          name: resolved.config.name,
          passes: resolved.passes,
        },
        params,
        since,
      ),
      (cause) =>
        new PipelineInputReadError({
          cause,
          message: `BQ query failed: ${cause.message}`,
          pipeline,
        }),
    );

    // 5. Zero items → immediate completion
    if (rawItems.length === 0) {
      yield* runTracker.markRunComplete(runId, lastCompleted?.watermark);
      yield* Effect.logInfo(`[pipeline:${pipeline}] No new items — run complete`);
      const emptyErrors: readonly string[] = [];
      return {
        dispatched: 0,
        errors: emptyErrors,
        failed: 0,
        itemCount: 0,
        pipeline,
        runId,
      } satisfies PipelineDispatchResult;
    }

    yield* Effect.logInfo(
      `[pipeline:${pipeline}] Found ${rawItems.length} items — creating pass-0 units`,
    );

    // 6. Create run + pass-0 units
    const itemIds = rawItems.map((item) => item.source_item_id);
    yield* pipelineTracker.createPipelineRun({ itemIds, pipeline, runId });

    // 7. Enqueue Cloud Tasks for pass-0
    let dispatched = 0;
    let failed = 0;
    const errors: string[] = [];

    for (const itemId of itemIds) {
      const payload: PipelineTaskPayload = {
        itemId,
        passIndex: 0,
        pipeline,
        runId,
        type: "pipeline",
      };

      const result = yield* Effect.either(taskDispatcher.enqueue(payload));
      if (result._tag === "Right") {
        dispatched++;
      } else {
        failed++;
        errors.push(`${itemId}: ${result.left.message}`);
      }
    }

    // 8. Update run with dispatch counts
    yield* runTracker.setTotalDispatched(runId, dispatched);

    if (dispatched === 0 && failed > 0) {
      yield* runTracker.markRunComplete(runId);
    }

    yield* Effect.logInfo(
      `[pipeline:${pipeline}] Dispatch complete: ${dispatched} enqueued, ${failed} failed`,
    );

    return {
      dispatched,
      errors,
      failed,
      itemCount: rawItems.length,
      pipeline,
      runId,
    } satisfies PipelineDispatchResult;
  });
