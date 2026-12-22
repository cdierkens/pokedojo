import { Effect } from "effect";

import type { DiscoverError } from "./errors.js";
import type { Source, WatermarkContext, WorkContext, WorkResult } from "./source.js";
import type { IngestRun, WorkUnit } from "./types.js";

import { WorkError } from "./source.js";

// --- Watermark Shape ---

/** Context passed to discoverItems — includes lastRun for sources that need it */
export interface WatermarkedDiscoverContext<TParams = unknown> {
  /**
   * Most recent completed run carrying a persisted watermark for this source
   * (null on first run or when no completed run has stored a watermark).
   */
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

/**
 * Drop duplicate `unit.id` values from a discovery batch, keeping the first
 * occurrence and preserving discovery order.
 *
 * A source that scrapes a listing can legitimately emit the same id many times:
 * a tournament occupying several listing rows, or a card that belongs to many
 * sets. Each duplicate becomes its own work unit — its own fetch and its own
 * duplicate row — so this scales every downstream cost by the duplication factor.
 *
 * `createWatermarkedSource` applies this automatically. Sources that implement
 * `Source` directly must call it themselves.
 */
export function dedupeUnits<T extends { readonly id: string }>(units: readonly T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const unit of units) {
    if (seen.has(unit.id)) continue;
    seen.add(unit.id);
    result.push(unit);
  }
  return result;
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
      const prevWatermark = readWatermarkValue(ctx.previousWatermark);
      // Only watermark IDs that succeeded — failed IDs will be retried on
      // next discover. Prefer succeededIds from context (sourced from units
      // subcollection). Fall back to run.succeededIds for legacy docs written
      // before the array was moved off the run doc.
      const succeededIds =
        ctx.succeededIds.length > 0
          ? ctx.succeededIds
          : (ctx.run.succeededIds ?? []);

      const merged: string[] = [];
      const seen = new Set<string>();
      for (const id of [...prevWatermark.processedIds, ...succeededIds]) {
        if (seen.has(id)) continue;
        seen.add(id);
        merged.push(id);
      }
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

          // Drop duplicates within the batch, then already-processed units
          const newUnits = dedupeUnits(units.filter((u) => !processedIds.has(u.id)));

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
  return readWatermarkValue(run?.watermark);
}

function readWatermarkValue(wm: Record<string, unknown> | undefined): StandardWatermark {
  if (wm == null) {
    return { processedIds: [], syncedAt: "" };
  }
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
