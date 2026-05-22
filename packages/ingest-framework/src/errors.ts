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

// --- Firestore Infrastructure Errors ---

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

export class TransformError extends Data.TaggedError("TransformError")<{
  readonly cause?: unknown;
  readonly inputId: string;
  readonly message: string;
  readonly source: string;
}> {}
