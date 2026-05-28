import { Data } from "effect";

export class PassExecutionError extends Data.TaggedError("PassExecutionError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly pass: string;
}> {}

export class PassValidationError extends Data.TaggedError("PassValidationError")<{
  readonly message: string;
  readonly pass: string;
}> {}

export class PipelineNotFoundError extends Data.TaggedError("PipelineNotFoundError")<{
  readonly pipeline: string;
}> {}
