import { Context, Effect } from "effect";

import type { TrackerError } from "./run-tracker.js";

import {
  PipelineChainError,
  PipelineInputReadError,
  PipelineIntermediateReadError,
  PipelineNotRegisteredError,
  PipelineOutputWriteError,
  PipelinePassError,
  PipelineUnitAlreadyProcessedError,
} from "./pipeline-errors.js";

// ---------------------------------------------------------------------------
// Pipeline Pass Configuration (for distributed execution)
// ---------------------------------------------------------------------------

/** Configuration for a single pass within a distributed pipeline */
export interface PipelinePassConfig {
  /** Whether this is the final pass (triggers sink write) */
  readonly isFinal: boolean;
  /** Pass name (must match the Pass.name) */
  readonly name: string;
  /** BQ table for audit writes */
  readonly outputTable: string;
}

// ---------------------------------------------------------------------------
// Distributed Pipeline Definition
// ---------------------------------------------------------------------------

/** A pipeline registered for distributed (Cloud Tasks) execution */
export interface DistributedPipeline {
  /** Human-readable description */
  readonly description: string;
  /** Query to find input items (pass-0 reads from BQ) */
  readonly inputQuery: (params: PipelineDispatchParams) => PipelineInputQueryConfig;
  /** Unique pipeline identifier */
  readonly name: string;
  /** Ordered pass configurations */
  readonly passes: readonly PipelinePassConfig[];
}

/** Params provided when triggering a pipeline dispatch */
export interface PipelineDispatchParams {
  readonly force?: boolean;
  readonly since?: string;
  readonly [key: string]: unknown;
}

/** Query configuration for reading pipeline input from BigQuery */
export interface PipelineInputQueryConfig {
  readonly contentType?: string;
  readonly metadataFilters?: readonly {
    readonly field: string;
    readonly op: "eq" | "gt" | "gte" | "lt" | "lte";
    readonly value: number | string;
  }[];
  readonly since?: string;
  readonly source?: string;
}

// ---------------------------------------------------------------------------
// Pipeline Orchestrator Service
// ---------------------------------------------------------------------------

/** Result of pipeline dispatch (creating pass-0 tasks) */
export interface PipelineDispatchResult {
  readonly dispatched: number;
  readonly errors: readonly string[];
  readonly failed: number;
  readonly itemCount: number;
  readonly pipeline: string;
  readonly runId: string;
}

/** Result of processing a single pipeline work unit */
export interface PipelineWorkResult {
  readonly childUnitId: string | null;
  readonly isRunComplete: boolean;
  readonly itemId: string;
  readonly passIndex: number;
  readonly passName: string;
  readonly runId: string;
  readonly status: "already_processed" | "failed" | "succeeded";
}

/** Cloud Task payload for pipeline work */
export interface PipelineTaskPayload {
  readonly itemId: string;
  readonly passIndex: number;
  readonly pipeline: string;
  readonly runId: string;
  readonly type: "pipeline";
}

/** All errors that can occur during pipeline dispatch */
export type PipelineDispatchError =
  | PipelineInputReadError
  | PipelineNotRegisteredError
  | TrackerError;

/** All errors that can occur during pipeline work */
export type PipelineWorkError =
  | PipelineChainError
  | PipelineIntermediateReadError
  | PipelineNotRegisteredError
  | PipelineOutputWriteError
  | PipelinePassError
  | PipelineUnitAlreadyProcessedError
  | TrackerError;

export interface PipelineOrchestrator {
  /** Dispatch pass-0 tasks for all new items */
  readonly dispatch: (
    pipeline: string,
    params?: PipelineDispatchParams,
  ) => Effect.Effect<PipelineDispatchResult, PipelineDispatchError>;

  /** Process a single pipeline work unit (one item × one pass) */
  readonly work: (
    payload: PipelineTaskPayload,
  ) => Effect.Effect<PipelineWorkResult, PipelineWorkError>;
}

export const PipelineOrchestrator =
  Context.GenericTag<PipelineOrchestrator>("@pokedojo/PipelineOrchestrator");
