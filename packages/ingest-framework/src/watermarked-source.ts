import { Effect } from "effect";

import type { DiscoverError } from "./errors.js";
import type { Source, WatermarkContext, WorkContext, WorkResult } from "./source.js";
import type { IngestRun, WorkUnit } from "./types.js";

import { WorkError } from "./source.js";

// --- Watermark Shape ---

/** Context passed to discoverItems — includes lastRun for sources that need it */
export interface WatermarkedDiscoverContext<TParams = unknown> {
  /** Last completed run (null on first run) */
  readonly lastRun: IngestRun | null;
  /** Parameters from the trigger */
  readonly params: TParams;
}

// --- Factory Config ---

/**
 * Simplified source configuration for the watermarked source factory.
 * Sources only need to provide discover + work logic — the factory handles
 * watermark accumulation, dedup filtering, and metadata capture automatically.
 */
export interface WatermarkedSourceConfig<TParams = unknown> {
  /**
   * Discover work units. Return ALL candidate units — the factory will
   * filter out previously-processed IDs automatically using the watermark.
   *
   * Unlike the raw Source.discover, you do NOT need to:
   * - Read the watermark
   * - Filter by processedIds
   * - Track discovered IDs in module state
   */
  readonly discoverItems: (
    ctx: WatermarkedDiscoverContext<TParams>
  ) => Effect.Effect<readonly WorkUnit[], DiscoverError>;

  /** Human-readable display name for attribution (e.g., "PokéBeach", "TCGPlayer") */
  readonly displayName: string;

  /**
   * Maximum number of IDs to retain in the watermark.
   * Oldest IDs are dropped when the cap is exceeded.
   * @default 1000
   */
  readonly maxWatermarkIds?: number;

  /** Unique source identifier (e.g., "twitter-pokemon", "reddit-posts") */
  readonly name: string;

  /**
   * Process a single work unit — fetch data, transform, write to BigQuery.
   * Must be idempotent (Cloud Tasks may deliver more than once).
   */
  readonly work: (
    unit: WorkUnit,
    ctx: WorkContext
  ) => Effect.Effect<WorkResult, WorkError>;
}

interface StandardWatermark {
  readonly processedIds: readonly string[];
  readonly syncedAt: string;
}

// --- Factory ---

const DEFAULT_MAX_WATERMARK_IDS = 1000;

/**
 * Creates a Source with built-in watermark management.
 *
 * Handles:
 * - Dedup: filters out units whose IDs appear in the previous watermark
 * - Metadata capture: stores discovered IDs on the run doc (no module-level state)
 * - Watermark computation: accumulates processedIds with a configurable cap
 *
 * Fixes the race condition in the old pattern where module-level `lastDiscoveredIds`
 * could be overwritten by concurrent dispatches.
 */
export function createWatermarkedSource<TParams = unknown>(
  config: WatermarkedSourceConfig<TParams>
): Source<TParams> {
  const maxIds = config.maxWatermarkIds ?? DEFAULT_MAX_WATERMARK_IDS;

  // Per-instance closure state — scoped to this source instance, not module-level.
  // Safe because each source is a singleton created at startup.
  // The key difference from the old pattern: this is reset on each discover() call,
  // so concurrent dispatches don't interfere.
  let lastDiscoveredIds: readonly string[] = [];

  return {
    computeWatermark: (ctx: WatermarkContext) => {
      const prevWatermark = readWatermark(ctx.run);
      // Only watermark IDs that succeeded — failed IDs will be retried on
      // next discover. Prefer succeededIds from context (sourced from units
      // subcollection). Fall back to run.succeededIds for legacy docs written
      // before the array was moved off the run doc.
      const succeededIds =
        ctx.succeededIds.length > 0
          ? ctx.succeededIds
          : (ctx.run.succeededIds ?? []);

      const merged = [...prevWatermark.processedIds, ...succeededIds];
      // Cap: keep only the most recent IDs
      const capped = merged.length > maxIds ? merged.slice(-maxIds) : merged;

      return Effect.succeed({
        processedIds: capped,
        syncedAt: new Date().toISOString(),
      });
    },

    discover: (ctx) => {
      return config.discoverItems(ctx).pipe(
        Effect.map((units) => {
          // Read previous watermark for dedup
          const prevWatermark = readWatermark(ctx.lastRun);
          const processedIds = new Set(prevWatermark.processedIds);

          // Dedup within the batch first. A source that scrapes a listing can
          // legitimately emit the same id many times (e.g. one tournament
          // occupying several listing rows). Those duplicates would each become
          // their own work unit — their own fetch, their own BQ MERGE job
          // (~20s of scheduling overhead each), and their own duplicate row.
          // See docs/adr/0010-bigquery-upsert-write-path.md.
          const seen = new Set<string>();
          // Filter out already-processed and duplicate units
          const newUnits = units.filter((u) => {
            if (seen.has(u.id)) return false;
            if (processedIds.has(u.id)) return false;
            seen.add(u.id);
            return true;
          });

          // Capture discovered IDs in closure (safe: one discover per dispatch)
          lastDiscoveredIds = newUnits.map((u) => u.id);

          return newUnits;
        })
      );
    },

    displayName: config.displayName,

    getDiscoveryMetadata: () => ({ discoveredIds: [...lastDiscoveredIds] }),

    name: config.name,

    work: config.work,
  };
}

// --- Helpers ---

function readWatermark(run: IngestRun | null): StandardWatermark {
  if (run?.watermark == null) {
    return { processedIds: [], syncedAt: "" };
  }
  const wm = run.watermark;
  // Support legacy field names (processedSlugs, processedVideoIds) for backward compat
  const raw = Array.isArray(wm.processedIds)
    ? wm.processedIds
    : Array.isArray(wm.processedSlugs)
      ? wm.processedSlugs
      : Array.isArray(wm.processedVideoIds)
        ? wm.processedVideoIds
        : [];
  const processedIds = raw.filter((id): id is string => typeof id === "string");
  const syncedAt = typeof wm.syncedAt === "string" ? wm.syncedAt : "";
  return { processedIds, syncedAt };
}
