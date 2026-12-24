import { Context, Effect, Layer } from "effect";
/**
 * TransformerRunner — orchestrates a pipeline run:
 *
 * 1. Read watermark (last successful run's newest ingested_at)
 * 2. Query BigQuery for new items since watermark
 * 3. Run all pipeline passes via the shared runner
 * 4. Write final output to sink (Firestore)
 * 5. Update watermark
 */
import { randomUUID } from "node:crypto";

import type { BigQueryReadError } from "../bigquery/errors.js";
import type { RawItemRow } from "../bigquery/schema.js";
import type { GeminiServiceApi } from "../summarize/gemini.js";
import type { PassExecutionError, SinkWriteError, WatermarkError } from "./errors.js";
import type { DraftApprovalNotificationError } from "./newsletter/notify.js";
import type { Pipeline, PipelineParams, PipelineRunResult, TransformerRun } from "./types.js";

import { runPipeline } from "./runner.js";
import { WatermarkService } from "./watermark.js";

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------

/** Reads raw items from BigQuery based on a PipelineInputQuery */
export interface TransformerBQReader {
  readonly queryForPipeline: (
    pipeline: Pipeline,
    params: PipelineParams,
    since: null | string,
  ) => Effect.Effect<readonly RawItemRow[], BigQueryReadError>;
}

export const TransformerBQReader = Context.GenericTag<TransformerBQReader>(
  "@pokedojo/TransformerBQReader",
);

/** Gemini LLM service dependency */
export interface TransformerLLM {
  readonly service: GeminiServiceApi;
}

export const TransformerLLM = Context.GenericTag<TransformerLLM>(
  "@pokedojo/TransformerLLM",
);

// ---------------------------------------------------------------------------
// Runner options
// ---------------------------------------------------------------------------

export interface TransformerRunner {
  readonly run: (
    options: TransformerRunOptions,
  ) => Effect.Effect<
    TransformerRunResult,
    | BigQueryReadError
    | DraftApprovalNotificationError
    | PassExecutionError
    | SinkWriteError
    | WatermarkError
  >;
}

// ---------------------------------------------------------------------------
// Runner result
// ---------------------------------------------------------------------------

export interface TransformerRunOptions {
  /** Skip sink write and watermark update */
  readonly dryRun?: boolean;
  /** Pipeline-specific params (force, since override, etc.) */
  readonly params?: PipelineParams;
  /** Pipeline to run */
  readonly pipeline: Pipeline;
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export interface TransformerRunResult {
  readonly itemsRead: number;
  readonly pipelineResult: PipelineRunResult;
  readonly runId: string;
  readonly skipped: boolean;
}

export const TransformerRunner = Context.GenericTag<TransformerRunner>(
  "@pokedojo/TransformerRunner",
);

// ---------------------------------------------------------------------------
// Live implementation
// ---------------------------------------------------------------------------

export const TransformerRunnerLive = Layer.effect(
  TransformerRunner,
  Effect.all([WatermarkService, TransformerBQReader, TransformerLLM]).pipe(
    Effect.map(([watermark, bqReader, llm]) => ({
      run: (options: TransformerRunOptions) => {
        const { dryRun = false, params = {}, pipeline } = options;

        return Effect.gen(function* () {
          const runId = randomUUID();

          // 1. Read watermark
          const lastRun: null | TransformerRun = yield* watermark.getLastRun(pipeline.name);
          const useWatermark = pipeline.useWatermark !== false;
          const since = useWatermark ? (params.since ?? lastRun?.lastWatermark ?? null) : null;

          yield* Effect.logInfo(
            `[${pipeline.name}] Starting run ${runId}` +
            (since ? ` (since: ${since})` : useWatermark ? " (full backfill)" : " (pipeline-defined window)") +
            (dryRun ? " [DRY RUN]" : ""),
          );

          // 2. Query BigQuery
          const rawItems = yield* bqReader.queryForPipeline(pipeline, params, since);

          if (rawItems.length === 0) {
            yield* Effect.logInfo(`[${pipeline.name}] No new items — skipping`);
            return {
              itemsRead: 0,
              pipelineResult: {
                outputs: [],
                passResults: [],
                runId,
                status: "completed" as const,
              },
              runId,
              skipped: true,
            };
          }

          yield* Effect.logInfo(`[${pipeline.name}] Read ${rawItems.length} items from BigQuery`);

          // 3. Run pipeline passes
          const ctx = {
            decklists: undefined,
            llm: llm.service,
            params,
            passOutputs: {} satisfies Record<string, readonly unknown[]>,
            rawItems,
            runId,
          };

          const pipelineResult = yield* runPipeline({
            ctx,
            input: rawItems,
            passes: pipeline.passes,
            writeToBQ: (_table, _rows) => Effect.void,
          });

          yield* Effect.logInfo(
            `[${pipeline.name}] Pipeline ${pipelineResult.status}: ` +
            `${pipelineResult.outputs.length} outputs from ${rawItems.length} inputs`,
          );

          // 4. Write to sink (unless dry-run or failed)
          if (!dryRun && pipeline.sink && pipelineResult.status !== "failed") {
            const sinkResult = yield* pipeline.sink.write(pipelineResult.outputs, {
              params,
              pipelineName: pipeline.name,
              runId,
            });
            yield* Effect.logInfo(
              `[${pipeline.name}] Sink wrote ${sinkResult.documentsWritten} docs to ${sinkResult.collection}`,
            );
          }

          // 5. Update watermark (unless dry-run)
          if (!dryRun) {
            const failed = pipelineResult.status === "failed";
            const newestIngested = rawItems.reduce(
              (max, item) => (item.ingested_at > max ? item.ingested_at : max),
              rawItems[0].ingested_at,
            );

            yield* watermark.saveRun({
              errors: pipelineResult.passResults.flatMap((p) => [...p.errors]),
              itemsProcessed: rawItems.length,
              lastRunAt: new Date().toISOString(),
              // On failure, keep the previous watermark so the failed batch is
              // retried next run instead of being silently skipped.
              lastWatermark: failed ? (lastRun?.lastWatermark ?? "") : newestIngested,
              outputCount: pipelineResult.outputs.length,
              pipelineName: pipeline.name,
              status: failed ? "failed" : "completed",
            });
          }

          return {
            itemsRead: rawItems.length,
            pipelineResult,
            runId,
            skipped: false,
          };
        }).pipe(
          Effect.annotateLogs({ mode: "transform", pipeline: pipeline.name }),
        );
      },
    })),
  ),
);
