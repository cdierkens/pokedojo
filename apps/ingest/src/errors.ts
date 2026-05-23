import { Data } from "effect";

/** Failure to enqueue tasks to Cloud Tasks queue */
export class EnqueueError extends Data.TaggedError("EnqueueError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly taskCount: number;
}> {}
