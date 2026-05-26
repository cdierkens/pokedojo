/**
 * BigQuery error types — granular, tagged errors for Effect pipelines.
 */
import { Data } from "effect";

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
  readonly failedRows?: number;
  readonly message: string;
}> {}
