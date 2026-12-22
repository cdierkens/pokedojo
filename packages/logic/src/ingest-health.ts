import type {
  SourceCadence,
  SourceHealth,
  SourceOutput,
  SourceOutputPolicy,
  SourceRunHealthSnapshot,
  SourceRunStatus,
} from "@pokedojo/types";

import { getSourceHealthConfig } from "@pokedojo/types";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const RUN_STALE_GRACE_MS = DAY_MS;

/** Recent-run window used for zero-output detection; also caps consecutive count. */
export const RECENT_RUNS_LIMIT = 15;

const CADENCE_INTERVAL_MS: Readonly<Record<SourceCadence, number>> = {
  daily: DAY_MS,
  weekly: 7 * DAY_MS,
};

const OUTPUT_STALE_AFTER_MS: Readonly<Record<SourceCadence, number>> = {
  daily: 3 * DAY_MS,
  weekly: 14 * DAY_MS,
};

export const runStaleAfterMs = (cadence: SourceCadence): number =>
  CADENCE_INTERVAL_MS[cadence] + RUN_STALE_GRACE_MS;

export const outputStaleAfterMs = (outputCadence: SourceCadence): number =>
  OUTPUT_STALE_AFTER_MS[outputCadence];

const zeroOutputRunThreshold = (cadence: SourceCadence, outputCadence: SourceCadence): number =>
  Math.max(1, Math.ceil(outputStaleAfterMs(outputCadence) / CADENCE_INTERVAL_MS[cadence]));

const isCompletedStatus = (status: SourceRunStatus): boolean =>
  status === "completed" || status === "completed_with_errors";

const runProducedOutput = (run: SourceRunHealthSnapshot): boolean =>
  run.rowsWritten !== undefined ? run.rowsWritten > 0 : run.itemsProcessed > 0;

export const classifySourceOutput = (args: {
  readonly cadence: SourceCadence;
  readonly now: Date;
  readonly outputCadence: SourceCadence;
  readonly outputPolicy: SourceOutputPolicy;
  readonly recentRuns: readonly SourceRunHealthSnapshot[];
}): SourceOutput => {
  const completedRuns = [...args.recentRuns]
    .filter((run) => isCompletedStatus(run.status))
    .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());

  if (completedRuns.length === 0) {
    return { consecutiveZeroRuns: 0, lastOutputAt: null, state: "unknown" };
  }

  let consecutiveZeroRuns = 0;
  let lastOutputAt: Date | null = null;
  for (const run of completedRuns) {
    if (runProducedOutput(run)) {
      lastOutputAt = run.completedAt ?? run.startedAt;
      break;
    }
    consecutiveZeroRuns += 1;
  }

  const lastOutputAtIso = lastOutputAt?.toISOString() ?? null;
  const ageMs = lastOutputAt ? args.now.getTime() - lastOutputAt.getTime() : null;
  const outputIsFresh = ageMs !== null && ageMs <= outputStaleAfterMs(args.outputCadence);

  if (args.outputPolicy === "quiet") {
    return {
      consecutiveZeroRuns,
      lastOutputAt: lastOutputAtIso,
      state: outputIsFresh ? "healthy" : "quiet",
    };
  }

  const isZeroOutput = consecutiveZeroRuns >= zeroOutputRunThreshold(args.cadence, args.outputCadence) ||
    (lastOutputAt !== null && !outputIsFresh);

  return {
    consecutiveZeroRuns,
    lastOutputAt: lastOutputAtIso,
    state: isZeroOutput ? "zero-output" : "healthy",
  };
};

export const classifySourceHealth = (args: {
  readonly activeRun: null | SourceRunHealthSnapshot;
  readonly lastRun: null | SourceRunHealthSnapshot;
  readonly now: Date;
  readonly recentRuns: readonly SourceRunHealthSnapshot[];
  readonly source: string;
}): { readonly health: SourceHealth; readonly output: SourceOutput } => {
  const config = getSourceHealthConfig(args.source);
  let health: SourceHealth;

  if (args.activeRun) {
    health = "running";
  } else if (!args.lastRun) {
    health = "stale";
  } else if (args.lastRun.status === "failed" || args.lastRun.status === "completed_with_errors") {
    health = "failing";
  } else if (args.lastRun.status !== "completed") {
    health = "running";
  } else {
    const anchor = args.lastRun.completedAt ?? args.lastRun.startedAt;
    health = args.now.getTime() - anchor.getTime() > runStaleAfterMs(config.cadence)
      ? "stale"
      : "healthy";
  }

  return {
    health,
    output: classifySourceOutput({
      cadence: config.cadence,
      now: args.now,
      outputCadence: config.outputCadence,
      outputPolicy: config.outputPolicy,
      recentRuns: args.recentRuns,
    }),
  };
};
