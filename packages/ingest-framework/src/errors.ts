import { Data } from "effect";

// --- Tagged Errors ---

export class DiscoverError extends Data.TaggedError("DiscoverError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly source: string;
}> {}

/** Enqueue to Cloud Tasks failed for some units */
export class EnqueueError extends Data.TaggedError("EnqueueError")<{
  readonly dispatched: number;
  readonly errors: readonly string[];
  readonly failed: number;
  readonly message: string;
}> {}

// --- Firestore Infrastructure Errors ---

export class FetchError extends Data.TaggedError("FetchError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly source: string;
  readonly workUnitId: string;
}> {}

/** gRPC 9: Missing composite index or other precondition */
export class FirestoreIndexMissingError extends Data.TaggedError("FirestoreIndexMissingError")<{
  readonly cause?: unknown;
  readonly indexUrl?: string;
  readonly message: string;
  readonly operation: string;
}> {}

/** gRPC 5: Database or collection does not exist */
export class FirestoreNotFoundError extends Data.TaggedError("FirestoreNotFoundError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly operation: string;
}> {}

/** gRPC 7: Insufficient permissions */
export class FirestorePermissionError extends Data.TaggedError("FirestorePermissionError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly operation: string;
}> {}

export class LoadError extends Data.TaggedError("LoadError")<{
  readonly errors: readonly string[];
  readonly failedCount: number;
  readonly message: string;
}> {}

export class RunTrackerError extends Data.TaggedError("RunTrackerError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly operation: string;
}> {}

// --- Orchestration Errors ---

/** Source is already running — mutex prevents concurrent dispatch */
export class SourceMutexError extends Data.TaggedError("SourceMutexError")<{
  readonly activeRunId: string;
  readonly message: string;
  readonly source: string;
}> {}

export class TransformError extends Data.TaggedError("TransformError")<{
  readonly cause?: unknown;
  readonly inputId: string;
  readonly message: string;
  readonly source: string;
}> {}

/** Requested source name is not registered */
export class UnknownSourceError extends Data.TaggedError("UnknownSourceError")<{
  readonly message: string;
  readonly source: string;
}> {}
