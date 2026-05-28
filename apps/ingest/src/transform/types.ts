import type { Duration, Effect } from "effect";
import type { Schema } from "effect";

import type { GeminiServiceApi } from "../summarize/gemini.js";
import type { PassExecutionError } from "./errors.js";

// ---------------------------------------------------------------------------
// Pass
// ---------------------------------------------------------------------------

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

/** Context available to every pass during execution */
export interface PassContext {
  /** Decklists for both players (resolved card names + TCGDex IDs) */
  readonly decklists?: {
    readonly playerA: ReadonlyArray<{ readonly cardId: string; readonly name: string }>;
    readonly playerB: ReadonlyArray<{ readonly cardId: string; readonly name: string }>;
  };
  readonly llm: GeminiServiceApi;
  readonly params: Record<string, unknown>;
  /** Accumulated outputs from previous passes, keyed by pass name */
  readonly passOutputs: Record<string, readonly unknown[]>;
  readonly runId: string;
}

// ---------------------------------------------------------------------------
// Pipeline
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
  readonly inputQuery: (params: Record<string, unknown>) => PipelineInputQuery;
  readonly name: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly passes: readonly Pass<any, any>[];
  readonly schedule?: string;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/** Query params for fetching pipeline input from BigQuery */
export interface PipelineInputQuery {
  readonly contentType?: string;
  readonly limit?: number;
  readonly since?: string;
  readonly source?: string;
  readonly table?: string;
}

export interface PipelineRunResult {
  readonly outputs: readonly unknown[];
  readonly passResults: readonly PassResult[];
  readonly runId: string;
  readonly status: "completed" | "completed_with_errors" | "failed";
}
