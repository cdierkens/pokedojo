import { Data } from "effect";

// --- Tagged Errors ---

export class DiscoverError extends Data.TaggedError("DiscoverError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly source: string;
}> {}

export class FetchError extends Data.TaggedError("FetchError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly source: string;
  readonly workUnitId: string;
}> {}

export class LoadError extends Data.TaggedError("LoadError")<{
  readonly errors: readonly string[];
  readonly failedCount: number;
  readonly message: string;
}> {}

export class RunTrackerError extends Data.TaggedError("RunTrackerError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export class TransformError extends Data.TaggedError("TransformError")<{
  readonly cause?: unknown;
  readonly inputId: string;
  readonly message: string;
  readonly source: string;
}> {}
