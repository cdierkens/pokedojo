import type { SourceOutput } from "@pokedojo/types";
import type { Context } from "effect";

import { classifySourceHealth, classifySourceOutput, RECENT_RUNS_LIMIT } from "@pokedojo/logic";
import { getSourceHealthConfig, TRACKED_INGEST_SOURCES } from "@pokedojo/types";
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
  readonly output: SourceOutput;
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
    readonly zeroOutput: number;
  };
}

export const KNOWN_SOURCES = TRACKED_INGEST_SOURCES;

/** Emit the alertable warning when a required-output source has sustained zero output. */
export const reportZeroOutputIfNeeded = (
  source: string,
  runStore: Context.Tag.Service<typeof RunStore>,
  now: Date = new Date(),
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const recentRuns = yield* Effect.either(
      runStore.getRecentRuns(source, RECENT_RUNS_LIMIT),
    );
    if (recentRuns._tag === "Left") {
      yield* Effect.logWarning("Zero-output check skipped").pipe(
        Effect.annotateLogs({
          error: String(recentRuns.left),
          source,
        }),
      );
      return;
    }

    const config = getSourceHealthConfig(source);
    const output = classifySourceOutput({
      cadence: config.cadence,
      now,
      outputCadence: config.outputCadence,
      outputPolicy: config.outputPolicy,
      recentRuns: recentRuns.right,
    });
    if (output.state !== "zero-output") return;

    yield* Effect.logWarning("Source completed with zero output").pipe(
      Effect.annotateLogs({
        consecutiveZeroRuns: output.consecutiveZeroRuns,
        lastOutputAt: output.lastOutputAt ?? "never",
        source,
      }),
    );
  });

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
        const [activeRun, recentRuns] = yield* Effect.all([
          sourceMutex.getActiveRun(source),
          runStore.getRecentRuns(source, RECENT_RUNS_LIMIT),
        ]);
        const lastRun = recentRuns[0] ?? null;

        const { health, output } = classifySourceHealth({
          activeRun,
          lastRun,
          now,
          recentRuns,
          source,
        });

        const result: SourceStatus = {
          activeRun: activeRun ? toActiveRunSummary(activeRun) : null,
          health,
          lastRun: lastRun ? toRunSummary(lastRun) : null,
          output,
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
    zeroOutput: sourceStatuses.filter((s) => s.output.state === "zero-output").length,
  };

  return { sources: sourceStatuses, summary } satisfies StatusSummary;
});
