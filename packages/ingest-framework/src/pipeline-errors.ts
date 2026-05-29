import { Data } from "effect";

// ---------------------------------------------------------------------------
// Pipeline Dispatch Errors
// ---------------------------------------------------------------------------

/** Pipeline not found in the registry */
export class PipelineNotRegisteredError extends Data.TaggedError("PipelineNotRegisteredError")<{
  readonly pipeline: string;
}> {}

/** Failed to read input items for pass-0 (BQ query failure) */
export class PipelineInputReadError extends Data.TaggedError("PipelineInputReadError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly pipeline: string;
}> {}

/** Failed to write intermediate output between passes */
export class PipelineOutputWriteError extends Data.TaggedError("PipelineOutputWriteError")<{
  readonly cause?: unknown;
  readonly itemId: string;
  readonly message: string;
  readonly passName: string;
}> {}

/** Failed to read intermediate input from a previous pass */
export class PipelineIntermediateReadError extends Data.TaggedError("PipelineIntermediateReadError")<{
  readonly itemId: string;
  readonly message: string;
  readonly passName: string;
}> {}

// ---------------------------------------------------------------------------
// Pipeline Work Errors
// ---------------------------------------------------------------------------

/** Pass execution failed for a specific item */
export class PipelinePassError extends Data.TaggedError("PipelinePassError")<{
  readonly cause?: unknown;
  readonly itemId: string;
  readonly message: string;
  readonly passIndex: number;
  readonly passName: string;
}> {}

/** Atomic chain transaction failed (output write + child creation + unit completion) */
export class PipelineChainError extends Data.TaggedError("PipelineChainError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly parentUnitId: string;
  readonly runId: string;
}> {}

/** Unit was already claimed or terminal — idempotent no-op */
export class PipelineUnitAlreadyProcessedError extends Data.TaggedError("PipelineUnitAlreadyProcessedError")<{
  readonly runId: string;
  readonly unitId: string;
}> {}
