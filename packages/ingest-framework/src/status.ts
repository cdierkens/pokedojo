import { Effect } from "effect";

import type { IngestRun } from "./types.js";

import { RunTracker } from "./run-tracker.js";

// --- Types ---

export interface ActiveRunSummary {
  readonly id: string;
  readonly itemsFailed: number;
  readonly itemsProcessed: number;
  readonly startedAt: string;
  readonly totalDispatched: null | number;
}

export interface RunSummary {
  readonly completedAt: null | string;
  readonly durationMs: null | number;
  readonly errors: readonly string[];
  readonly id: string;
  readonly itemsFailed: number;
  readonly itemsProcessed: number;
  readonly startedAt: string;
  readonly status: IngestRun["status"];
}

export type SourceHealth = "failing" | "healthy" | "running" | "stale";

export interface SourceStatus {
  readonly activeRun: ActiveRunSummary | null;
  readonly health: SourceHealth;
  readonly lastRun: null | RunSummary;
  readonly source: string;
}

export interface StatusSummary {
  readonly sources: readonly SourceStatus[];
  readonly summary: {
    readonly failing: number;
    readonly healthy: number;
    readonly running: number;
    readonly stale: number;
    readonly totalSources: number;
  };
}

// --- Constants ---

const STALE_THRESHOLD_MS = 48 * 60 * 60 * 1000; // 48 hours

// --- Known Sources ---

/** All registered sources in the ingest pipeline */
export const KNOWN_SOURCES = [
  "limitless-decklists",
  "limitless-meta",
  "limitless-tournaments",
  "pokebeach-articles",
  "pokemon-news",
  "reddit-posts",
  "tcgdex",
  "twitter",
  "youtube-community",
  "youtube-vods",
] as const;

// --- Implementation ---

const classifyHealth = (
  lastRun: IngestRun | null,
  activeRun: IngestRun | null,
  now: Date,
): SourceHealth => {
  if (activeRun) return "running";
  if (!lastRun) return "stale";
  if (lastRun.status === "failed" || lastRun.status === "completed_with_errors") {
    return "failing";
  }
  const age = now.getTime() - (lastRun.completedAt ?? lastRun.startedAt).getTime();
  return age > STALE_THRESHOLD_MS ? "stale" : "healthy";
};

const toRunSummary = (run: IngestRun): RunSummary => ({
  completedAt: run.completedAt?.toISOString() ?? null,
  durationMs:
    run.completedAt
      ? run.completedAt.getTime() - run.startedAt.getTime()
      : null,
  errors: run.errors.length > 0 ? run.errors.slice(0, 5) : [],
  id: run.id,
  itemsFailed: run.itemsFailed,
  itemsProcessed: run.itemsProcessed,
  startedAt: run.startedAt.toISOString(),
  status: run.status,
});

const toActiveRunSummary = (run: IngestRun): ActiveRunSummary => ({
  id: run.id,
  itemsFailed: run.itemsFailed,
  itemsProcessed: run.itemsProcessed,
  startedAt: run.startedAt.toISOString(),
  totalDispatched: run.totalDispatched ?? null,
});

/**
 * Queries Firestore for the status of all known ingest sources.
 * Returns a summary with per-source health classification.
 *
 * NOTE: getLastCompletedRun returns "completed" | "completed_with_errors" runs.
 * To detect "failing" state, we check if the last completed run has
 * completed_with_errors status. Fully failed runs (where no units succeeded)
 * won't appear here — they'll show as "stale" which is appropriate since
 * the pipeline effectively didn't run.
 */
export const getStatusSummary = Effect.gen(function* () {
  const tracker = yield* RunTracker;
  const now = new Date();

  const sourceStatuses = yield* Effect.all(
    KNOWN_SOURCES.map((source) =>
      Effect.gen(function* () {
        const [lastRun, activeRun] = yield* Effect.all([
          tracker.getLastCompletedRun(source),
          tracker.getActiveRun(source),
        ]);

        const health = classifyHealth(lastRun, activeRun, now);

        const result: SourceStatus = {
          activeRun: activeRun ? toActiveRunSummary(activeRun) : null,
          health,
          lastRun: lastRun ? toRunSummary(lastRun) : null,
          source,
        };
        return result;
      })
    ),
    { concurrency: 5 },
  );

  const summary = {
    failing: sourceStatuses.filter((s) => s.health === "failing").length,
    healthy: sourceStatuses.filter((s) => s.health === "healthy").length,
    running: sourceStatuses.filter((s) => s.health === "running").length,
    stale: sourceStatuses.filter((s) => s.health === "stale").length,
    totalSources: sourceStatuses.length,
  };

  return { sources: sourceStatuses, summary } satisfies StatusSummary;
});
