/**
 * BigQuery error types — granular, tagged errors for Effect pipelines.
 */
import { Data } from "effect";

/** Per-row error detail extracted from PartialFailureError */
export interface BqRowError {
  readonly message: string;
  readonly reason: string;
  readonly row_id?: string;
}

export class BigQueryAuthError extends Data.TaggedError("BigQueryAuthError")<{
  readonly message: string;
}> {}

export class BigQueryDecodeError extends Data.TaggedError(
  "BigQueryDecodeError",
)<{
  readonly message: string;
  readonly row?: unknown;
}> {}

export class BigQueryReadError extends Data.TaggedError("BigQueryReadError")<{
  readonly message: string;
}> {}

export class BigQuerySchemaError extends Data.TaggedError(
  "BigQuerySchemaError",
)<{
  readonly message: string;
  readonly row?: unknown;
}> {}

export class BigQueryWriteError extends Data.TaggedError("BigQueryWriteError")<{
  readonly details?: readonly BqRowError[];
  readonly failedRows?: number;
  readonly message: string;
  /** True when the same rows may be re-sent: transport/connection failures, not row rejections. */
  readonly retryable?: boolean;
  readonly totalFailedRows?: number;
}> {}
