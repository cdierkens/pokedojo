import type { Effect } from "effect";

import type { DiscoverError } from "./errors.js";
import type { IngestRun, WorkUnit } from "./types.js";

// --- Source Interface (replaces IngestSource for distributed orchestration) ---

export interface DiscoverContext<TParams = unknown> {
  /**
   * Most recent completed run carrying a persisted watermark for this source
   * (null on first run or when no completed run has stored a watermark).
   */
  readonly lastRun: IngestRun | null;
  /** Parameters from the trigger (limits, date ranges, cursors, etc.) */
  readonly params: TParams;
}

// --- Context Types ---

/**
 * A registered data source for the generalized ingest pipeline.
 * Each source implements discover (find work) and work (process one unit).
 */
export interface Source<TParams = unknown> {
  /**
   * Compute the watermark to store when the run completes.
   * Called after all units reach terminal state.
   * Returns an opaque record stored on the Run doc for the next dispatch.
   *
   * If omitted, no watermark is stored.
   */
  readonly computeWatermark?: (
    ctx: WatermarkContext
  ) => Effect.Effect<Record<string, unknown>, never>;

  /**
   * Discover work units to process.
   * Receives the last completed run carrying a watermark and trigger params.
   * Returns work units to be dispatched — one Cloud Task per unit.
   */
  readonly discover: (
    ctx: DiscoverContext<TParams>
  ) => Effect.Effect<readonly WorkUnit[], DiscoverError>;

  /** Human-readable display name for attribution (e.g., "PokéBeach", "TCGPlayer") */
  readonly displayName: string;

  /**
   * Return metadata collected during discover() to be stored on the run document.
   * Called by the dispatch orchestrator immediately after discover().
   * This metadata is available to computeWatermark() via ctx.run.metadata
   * when the run completes (potentially in a different process).
   *
   * If omitted, no metadata is stored.
   */
  readonly getDiscoveryMetadata?: () => Record<string, unknown>;

  /** Unique identifier (e.g., "tcgdex-cards", "reddit", "youtube") */
  readonly name: string;

  /**
   * Process a single work unit. Responsible for:
   * - Fetching data for this item
   * - Transforming to BigQuery row format
   * - Writing to BigQuery via streaming insert
   *
   * Must be idempotent — Cloud Tasks may deliver more than once.
   * Throw TransientWorkError for retriable failures (network, rate limit).
   * Throw WorkError for permanent failures (bad data, 404).
   */
  readonly work: (
    unit: WorkUnit,
    ctx: WorkContext
  ) => Effect.Effect<WorkResult, WorkError>;
}

export interface WatermarkContext {
  /** Params that triggered this run */
  readonly params: Record<string, unknown>;
  /**
   * Watermark persisted by the most recent completed run carrying a watermark.
   * Undefined on the first run or when no completed run stored a watermark.
   * Sources should accumulate against this instead of `run.watermark`, which
   * belongs to the current run and is not persisted until after this call.
   */
  readonly previousWatermark: Record<string, unknown> | undefined;
  /** The run that just completed */
  readonly run: IngestRun;
  /**
   * IDs of work units that succeeded in this run, sourced from the units
   * subcollection. Populated by the orchestrator before invoking
   * computeWatermark(). Prefer this over `run.succeededIds`, which is a
   * legacy field kept only for reading historic docs.
   */
  readonly succeededIds: readonly string[];
}

export interface WorkContext {
  /** The run this unit belongs to */
  readonly runId: string;
  /** Source name (for BigQuery table routing, logging) */
  readonly source: string;
}

export interface WorkResult {
  /** Number of rows written to BigQuery */
  readonly rowsWritten: number;
}

// --- Work Errors ---

/** Transient work failure — worker returns 500 so Cloud Tasks retries */
export class TransientWorkError {
  readonly _tag = "TransientWorkError";
  constructor(
    readonly message: string,
    readonly cause?: unknown
  ) {}
}

/** Permanent work failure — will NOT be retried by Cloud Tasks */
export class WorkError {
  readonly _tag = "WorkError";
  constructor(
    readonly message: string,
    readonly cause?: unknown
  ) {}
}

// --- Error classification helper ---

const TRANSIENT_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT"]);
const TRANSIENT_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504]);

/** Classify whether an error is transient (retriable) or permanent */
export const isTransientError = (error: unknown): boolean => {
  if (error instanceof TransientWorkError) return true;
  if (error instanceof WorkError) return false;

  if (error != null && typeof error === "object") {
    const rec = error as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof check
    // Node.js network errors
    if ("code" in rec && typeof rec.code === "string") {
      return TRANSIENT_CODES.has(rec.code);
    }
    // HTTP status codes
    if ("status" in rec && typeof rec.status === "number") {
      return TRANSIENT_STATUS_CODES.has(rec.status);
    }
    // FetchError with statusCode
    if ("statusCode" in rec && typeof rec.statusCode === "number") {
      return TRANSIENT_STATUS_CODES.has(rec.statusCode);
    }
  }

  // Unknown errors are treated as transient (retry is safer than losing data)
  return true;
};
