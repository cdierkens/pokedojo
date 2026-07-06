import { Data } from "effect";

export class IncompleteMetadataError extends Data.TaggedError("IncompleteMetadataError")<{
  readonly missingFields: readonly string[];
  readonly rowId: string;
}> {}

export class MalformedMetadataError extends Data.TaggedError("MalformedMetadataError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly rowId: string;
}> {}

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

export class SinkWriteError extends Data.TaggedError("SinkWriteError")<{
  readonly cause?: unknown;
  readonly collection: string;
  readonly message: string;
}> {}

export class WatermarkError extends Data.TaggedError("WatermarkError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly pipeline: string;
}> {}
