import { Context, Effect } from "effect";

import type { TrackerError } from "./run-tracker.js";

// ---------------------------------------------------------------------------
// Pipeline Run Tracker — extends RunTracker with pipeline-specific methods
// ---------------------------------------------------------------------------

/** Result of completing a unit and optionally chaining the next pass */
export interface ChainResult {
  /** Whether the entire run is now complete (all units terminal) */
  readonly isRunComplete: boolean;
  /** Whether any units in the run failed */
  readonly hasFailures: boolean;
}

/** A unit that was created but never picked up (orphaned after enqueue failure) */
export interface OrphanedUnit {
  readonly itemId: string;
  readonly passIndex: number;
  readonly unitId: string;
}

export interface PipelineRunTracker {
  /**
   * Atomic: mark current unit succeeded + create child unit + update run counters.
   * If childUnitId is null, this is a final pass — no child is created.
   * Idempotent: no-op if unit is already terminal.
   */
  readonly completeUnitAndChain: (args: {
    readonly childUnitId: string | null;
    readonly runId: string;
    readonly unitId: string;
  }) => Effect.Effect<ChainResult, TrackerError>;

  /**
   * Create a pipeline run with pass-0 units for each item.
   * Unit IDs are deterministic: `{runId}:{passIndex}:{itemId}`
   */
  readonly createPipelineRun: (args: {
    readonly itemIds: readonly string[];
    readonly pipeline: string;
    readonly runId: string;
  }) => Effect.Effect<void, TrackerError>;

  /**
   * Mark a unit as failed + increment terminal counter.
   * Returns whether the run is now complete.
   * Idempotent: no-op if unit is already terminal.
   */
  readonly failUnit: (args: {
    readonly error: string;
    readonly runId: string;
    readonly unitId: string;
  }) => Effect.Effect<ChainResult, TrackerError>;

  /**
   * Find units that are in "pending" state past their expected pickup time.
   * Used by reconciliation to re-enqueue dropped tasks.
   */
  readonly findOrphanedUnits: (
    runId: string,
  ) => Effect.Effect<readonly OrphanedUnit[], TrackerError>;
}

export const PipelineRunTracker =
  Context.GenericTag<PipelineRunTracker>("@pokedojo/PipelineRunTracker");

// ---------------------------------------------------------------------------
// Deterministic Unit ID helpers
// ---------------------------------------------------------------------------

/** Generate a deterministic unit ID for a pipeline pass */
export const makePipelineUnitId = (
  runId: string,
  passIndex: number,
  itemId: string,
): string => `${runId}:pass-${passIndex}:${itemId}`;

/** Parse a pipeline unit ID back into components */
export const parsePipelineUnitId = (
  unitId: string,
): { readonly itemId: string; readonly passIndex: number; readonly runId: string } | null => {
  const match = unitId.match(/^(.+):pass-(\d+):(.+)$/);
  if (!match) return null;
  return {
    itemId: match[3],
    passIndex: parseInt(match[2], 10),
    runId: match[1],
  };
};
