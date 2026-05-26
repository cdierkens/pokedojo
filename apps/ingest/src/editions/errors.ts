/**
 * Edition store error types.
 */
import { Data } from "effect";

export class EditionReadError extends Data.TaggedError("EditionReadError")<{
  readonly message: string;
}> {}

export class EditionWriteError extends Data.TaggedError("EditionWriteError")<{
  readonly message: string;
}> {}
