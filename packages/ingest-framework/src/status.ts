import { Effect } from "effect";

import type { IngestRun } from "./types.js";

import { RunStore } from "./run-store.js";
import { SourceMutex } from "./source-mutex.js";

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

const STALE_THRESHOLD_MS = 48 * 60 * 60 * 1000;

export const KNOWN_SOURCES = [
  "limitless-decklists",
  "limitless-matchups",
  "limitless-meta",
  "limitless-tournaments",
  "pokebeach-articles",
  "pokemon-news",
  "pokemoncard-articles",
  "reddit-posts",
  "tcgdex",
  "tcgplayer-articles",
  "twitter",
  "youtube-community",
  "youtube-vods",
] as const;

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
  // Non-terminal statuses (dispatched/dispatching/running) that somehow aren't
  // reported as active — treat as still running rather than healthy/stale.
  if (lastRun.status !== "completed") return "running";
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

export const getStatusSummary = Effect.gen(function* () {
  const runStore = yield* RunStore;
  const sourceMutex = yield* SourceMutex;
  const now = new Date();

  const sourceStatuses = yield* Effect.all(
    KNOWN_SOURCES.map((source) =>
      Effect.gen(function* () {
        const [lastRun, activeRun] = yield* Effect.all([
          runStore.getLatestRun(source),
          sourceMutex.getActiveRun(source),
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
