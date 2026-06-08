import { Context, Effect } from "effect";

import type { TrackerError } from "./run-tracker-shared.js";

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
// Distributed Pipeline Definition
// ---------------------------------------------------------------------------

export interface DistributedPipeline {
  readonly description: string;
  readonly inputQuery: (params: PipelineDispatchParams) => PipelineInputQueryConfig;
  readonly name: string;
  readonly passes: readonly PipelinePassConfig[];
}

export type PipelineDispatchError =
  | PipelineInputReadError
  | PipelineNotRegisteredError
  | TrackerError;

export interface PipelineDispatchParams {
  readonly force?: boolean;
  readonly [key: string]: unknown;
  readonly since?: string;
}

export interface PipelineDispatchResult {
  readonly dispatched: number;
  readonly errors: readonly string[];
  readonly failed: number;
  readonly itemCount: number;
  readonly pipeline: string;
  readonly runId: string;
}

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

export interface PipelineOrchestrator {
  readonly dispatch: (
    pipeline: string,
    params?: PipelineDispatchParams,
  ) => Effect.Effect<PipelineDispatchResult, PipelineDispatchError>;
  readonly work: (
    payload: PipelineTaskPayload,
  ) => Effect.Effect<PipelineWorkResult, PipelineWorkError>;
}

export interface PipelinePassConfig {
  readonly isFinal: boolean;
  readonly name: string;
  readonly outputTable: string;
}

export interface PipelineTaskPayload {
  readonly itemId: string;
  readonly passIndex: number;
  readonly pipeline: string;
  readonly runId: string;
  readonly type: "pipeline";
}

export type PipelineWorkError =
  | PipelineChainError
  | PipelineIntermediateReadError
  | PipelineNotRegisteredError
  | PipelineOutputWriteError
  | PipelinePassError
  | PipelineUnitAlreadyProcessedError
  | TrackerError;

export interface PipelineWorkResult {
  readonly childUnitId: null | string;
  readonly isRunComplete: boolean;
  readonly itemId: string;
  readonly passIndex: number;
  readonly passName: string;
  readonly runId: string;
  readonly status: "already_processed" | "failed" | "succeeded";
}

export const PipelineOrchestrator =
  Context.GenericTag<PipelineOrchestrator>("@pokedojo/PipelineOrchestrator");
