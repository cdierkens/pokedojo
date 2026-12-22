import type { Effect, Stream } from "effect";

import type { DiscoverError, FetchError, TransformError } from "./errors.js";

// --- Core Types ---

/** API budget tracking to prevent overuse */
export interface Budget {
  readonly isExhausted: () => boolean;
  readonly maxRequests: number;
  readonly requestsUsed: number;
}

/**
 * Execution mode determines rate limiting behavior:
 * - "local": CLI/dev — applies requestDelayMs + concurrency limits
 * - "cloud-task": Running as a fanned-out Cloud Task — no artificial delay
 *   (rate limiting is managed by the Cloud Tasks queue dispatch rate)
 */
export type ExecutionMode = "cloud-task" | "local";

/** Persisted run record */
export interface IngestRun {
  readonly completedAt: Date | null;
  readonly errors: readonly string[];
  readonly id: string;
  readonly itemsFailed: number;
  readonly itemsProcessed: number;
  /** Last activity timestamp — bumped on each unit transition. Used for TTL-based mutex expiry. */
  readonly lastActivity?: Date;
  readonly metadata?: Record<string, unknown>;
  /** Trigger params (for debugging/replay) */
  readonly params?: Record<string, unknown>;
  /** Actual rows written to raw_items. Optional for legacy run docs. */
  readonly rowsWritten?: number;
  readonly source: string;
  readonly startedAt: Date;
  readonly status: "completed" | "completed_with_errors" | "dispatched" | "dispatching" | "failed" | "running";
  /**
   * @deprecated Legacy field. New runs do not write this — succeeded unit IDs
   * live on the units subcollection. Watermark computation queries there via
   * `RunStore.listSucceededUnitIds`. Kept optional-readable for historic docs.
   */
  readonly succeededIds?: readonly string[];
  /** Total work units dispatched to Cloud Tasks */
  readonly totalDispatched?: number;
  /** Watermark data — source-specific, opaque to orchestration */
  readonly watermark?: Record<string, unknown>;
}

export interface IngestRunnerConfig {
  readonly concurrency: number;
  readonly maxErrors: number;
  /** Cap the number of work units to process. Useful for testing. Default: unlimited */
  readonly maxWorkUnits?: number;
  /** Execution mode. Default: "local" */
  readonly mode?: ExecutionMode;
  /** Delay in ms between each fetch request (rate limiting). Only applies in "local" mode. Default: 0 */
  readonly requestDelayMs?: number;
}

/**
 * An ingest source adapter.
 * TConfig = source-specific configuration (seeds, API keys, etc.)
 * TInput = the raw data shape fetched for each work unit
 */
export interface IngestSource<TConfig, TInput> {
  /** Configuration for this source */
  readonly config: TConfig;

  /**
   * Discover work units to process.
   * Returns a Stream to support unbounded discovery (pagination, crawl).
   */
  readonly discover: (
    ctx: RunContext
  ) => Stream.Stream<WorkUnit, DiscoverError>;

  /**
   * Fetch raw data for a work unit.
   */
  readonly fetch: (
    unit: WorkUnit
  ) => Effect.Effect<TInput, FetchError, never>;

  /** Unique name for this source (used in run tracking) */
  readonly name: string;

  /**
   * Optional filter: should this work unit be processed?
   * Used for deduplication / change detection.
   * Defaults to true if not provided.
   */
  readonly shouldProcess?: (
    unit: WorkUnit,
    ctx: RunContext
  ) => Effect.Effect<boolean, never, never>;

  /**
   * Transform raw data into OutputItems for persistence.
   * A single input may produce multiple outputs (e.g., cards + set metadata).
   */
  readonly transform: (
    input: TInput,
    unit: WorkUnit
  ) => Effect.Effect<readonly OutputItem[], TransformError, never>;
}

/** An item to write to Firestore */
export interface OutputItem {
  readonly collection: string;
  readonly data: Record<string, unknown>;
  readonly docId: string;
}

/** Context passed to source methods for cursor resumption and budget tracking */
export interface RunContext {
  readonly budget: Budget;
  readonly lastRun: IngestRun | null;
}

// --- Source Interface ---

/** Stats returned after a run completes */
export interface RunStats {
  readonly errors: readonly string[];
  readonly itemsFailed: number;
  readonly itemsProcessed: number;
  readonly rowsWritten?: number;
}

// --- Runner Configuration ---

/** A unit of work discovered by a source (e.g., a set to sync) */
export interface WorkUnit {
  readonly id: string;
  readonly metadata?: Record<string, unknown>;
}
