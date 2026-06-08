import { Context, Effect } from "effect";

import type { TrackerError } from "./run-tracker-shared.js";

// ---------------------------------------------------------------------------
// Pipeline Run Tracker — extends run services with pipeline-specific methods
// ---------------------------------------------------------------------------

/** Result of completing a unit and optionally chaining the next pass */
export interface ChainResult {
  /** Whether any units in the run failed */
  readonly hasFailures: boolean;
  /** Whether the entire run is now complete (all units terminal) */
  readonly isRunComplete: boolean;
}

/** A unit that was created but never picked up (orphaned after enqueue failure) */
export interface OrphanedUnit {
  readonly itemId: string;
  readonly passIndex: number;
  readonly unitId: string;
}

export interface PipelineRunTracker {
  readonly completeUnitAndChain: (args: {
    readonly childUnitId: null | string;
    readonly runId: string;
    readonly unitId: string;
  }) => Effect.Effect<ChainResult, TrackerError>;
  readonly createPipelineRun: (args: {
    readonly itemIds: readonly string[];
    readonly pipeline: string;
    readonly runId: string;
  }) => Effect.Effect<void, TrackerError>;
  readonly failUnit: (args: {
    readonly error: string;
    readonly runId: string;
    readonly unitId: string;
  }) => Effect.Effect<ChainResult, TrackerError>;
  readonly findOrphanedUnits: (
    runId: string,
  ) => Effect.Effect<readonly OrphanedUnit[], TrackerError>;
}

export const PipelineRunTracker =
  Context.GenericTag<PipelineRunTracker>("@pokedojo/PipelineRunTracker");

export const makePipelineUnitId = (
  runId: string,
  passIndex: number,
  itemId: string,
): string => `${runId}:pass-${passIndex}:${itemId}`;

export const parsePipelineUnitId = (
  unitId: string,
): null | { readonly itemId: string; readonly passIndex: number; readonly runId: string } => {
  const match = /^(.+):pass-(\d+):(.+)$/.exec(unitId);
  if (!match) return null;
  return {
    itemId: match[3],
    passIndex: parseInt(match[2], 10),
    runId: match[1],
  };
};
