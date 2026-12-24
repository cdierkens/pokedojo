import type { Duration, Effect } from "effect";
import type { Schema } from "effect";

import type { RawItemRow } from "../bigquery/schema.js";
import type { GeminiServiceApi } from "../summarize/gemini.js";
import type { PassExecutionError, SinkWriteError } from "./errors.js";
import type { DraftApprovalNotificationError } from "./newsletter/notify.js";

// ---------------------------------------------------------------------------
// Pass
// ---------------------------------------------------------------------------

/** Condition applied to a JSON metadata field */
export interface MetadataFilter {
  readonly field: string;
  readonly op: "eq" | "gt" | "gte" | "lt" | "lte";
  readonly value: number | string;
}

/** A single transformation pass within a pipeline */
export interface Pass<TInput = unknown, TOutput = unknown> {
  readonly execute: (
    input: readonly TInput[],
    ctx: PassContext,
  ) => Effect.Effect<readonly TOutput[], PassExecutionError>;
  readonly name: string;
  readonly outputSchema: Schema.Schema.Any;
  /** BQ table to persist output. Omit for in-memory-only passes. */
  readonly outputTable?: string;
}

// ---------------------------------------------------------------------------
// Pipeline Params
// ---------------------------------------------------------------------------

/** Context available to every pass during execution */
export interface PassContext {
  /** Vertex AI context cache name (if resolved) */
  readonly cacheName?: string;
  /** Decklists for both players (resolved card names + TCGDex IDs) */
  readonly decklists?: {
    readonly playerA: readonly { readonly cardId: string; readonly name: string }[];
    readonly playerB: readonly { readonly cardId: string; readonly name: string }[];
  };
  readonly llm: GeminiServiceApi;
  readonly params: PipelineParams;
  /** Accumulated outputs from previous passes, keyed by pass name */
  readonly passOutputs: Record<string, readonly unknown[]>;
  /** Raw BQ items (available for passes that need source context) */
  readonly rawItems?: readonly RawItemRow[];
  readonly runId: string;
}

// ---------------------------------------------------------------------------
// Pipeline Sink
// ---------------------------------------------------------------------------

export interface PassResult {
  readonly duration: Duration.Duration;
  readonly errors: readonly string[];
  readonly inputCount: number;
  readonly outputCount: number;
  readonly passName: string;
}

/** A complete multi-pass pipeline definition */
export interface Pipeline {
  readonly description: string;
  readonly inputQuery: (params: PipelineParams) => PipelineInputQuery;
  readonly name: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly passes: readonly Pass<any, any>[];
  /** Cron expression for scheduling. Null = manual only. */
  readonly schedule?: null | string;
  /** Where to write final output. Omit for dry-run/output-to-file only. */
  readonly sink?: PipelineSink;
  /**
   * Gate input on the ingested_at watermark from the last run (default true).
   * Set false for pipelines that define their own window (e.g. published_at).
   */
  readonly useWatermark?: boolean;
}

/** Query params for fetching pipeline input from BigQuery */
export interface PipelineInputQuery {
  /** Filter by category values */
  readonly categories?: readonly string[];
  readonly contentType?: string;
  /** Exclude specific content types */
  readonly excludeContentTypes?: readonly string[];
  /** Allowlist of content types */
  readonly includeContentTypes?: readonly string[];
  readonly limit?: number;
  /** JSON metadata field conditions (e.g., duration_seconds < 3600) */
  readonly metadataFilters?: readonly MetadataFilter[];
  /** ISO floor on published_at (falls back to ingested_at when null) */
  readonly publishedSince?: string;
  readonly since?: string;
  readonly source?: string;
  readonly table?: string;
}

export interface PipelineParams {
  /** Force run even if watermark is recent or insufficient items */
  readonly force?: boolean;
  /** Additional pipeline-specific params */
  readonly [key: string]: unknown;
  /** Override: process since this date instead of watermark */
  readonly since?: string;
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------

export interface PipelineRunResult {
  readonly outputs: readonly unknown[];
  readonly passResults: readonly PassResult[];
  readonly runId: string;
  readonly status: "completed" | "completed_with_errors" | "failed";
}

/** Writes final pipeline output to a destination store (e.g., Firestore) */
export interface PipelineSink {
  readonly write: (
    outputs: readonly unknown[],
    ctx: SinkContext,
  ) => Effect.Effect<SinkResult, DraftApprovalNotificationError | SinkWriteError>;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface SinkContext {
  readonly params: PipelineParams;
  readonly pipelineName: string;
  readonly runId: string;
}

export interface SinkResult {
  readonly collection: string;
  readonly documentsWritten: number;
}

// ---------------------------------------------------------------------------
// Transformer Run (watermark tracking)
// ---------------------------------------------------------------------------

/** Persisted in Firestore: transformer_runs/{pipelineName} */
export interface TransformerRun {
  readonly errors: readonly string[];
  readonly itemsProcessed: number;
  readonly lastRunAt: string;
  readonly lastWatermark: string;
  readonly outputCount: number;
  readonly pipelineName: string;
  readonly status: "completed" | "failed";
}
