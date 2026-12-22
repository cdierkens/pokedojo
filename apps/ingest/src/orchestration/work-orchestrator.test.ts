import type { Source } from "@pokedojo/ingest-framework/src/source.js";

import {
  RunCompletion,
  RunStore,
  UnitTracker,
} from "@pokedojo/ingest-framework";
import { Effect, HashMap, Layer, Logger, LogLevel } from "effect";
import { describe, expect, it } from "vitest";

import { makeSourceRegistry } from "../sources/registry.js";
import { WorkOrchestrator, WorkOrchestratorLive } from "./work-orchestrator.js";

function captureLogs() {
  const entries: { annotations: Record<string, unknown>; message: string }[] = [];
  const logger = Logger.make(({ annotations, message }) => {
    const flat: Record<string, unknown> = {};
    for (const [k, v] of HashMap.toEntries(annotations)) flat[k] = v;
    entries.push({ annotations: flat, message: String(message) });
  });
  return { entries, logger };
}

function makeLayers(opts: {
  recentRuns: readonly ReturnType<typeof makeRun>[];
  rowsWritten: number;
}) {
  const source: Source = {
    discover: () => Effect.die("not used"),
    displayName: "PokéGym",
    name: "pokegym-articles",
    work: () => Effect.succeed({ rowsWritten: opts.rowsWritten }),
  };

  return Layer.mergeAll(
    makeSourceRegistry({ "pokegym-articles": source }),
    Layer.succeed(
      RunCompletion,
      RunCompletion.of({
        completeRun: () => Effect.void,
        markRunComplete: () => Effect.void,
      }),
    ),
    Layer.succeed(
      RunStore,
      RunStore.of({
        createCompletedRun: () => Effect.die("not used"),
        failRun: () => Effect.void,
        findStaleRuns: () => Effect.succeed([]),
        getLastCompletedRun: () => Effect.succeed(null),
        getLastRun: () => Effect.succeed(null),
        getRecentRuns: () => Effect.succeed(opts.recentRuns),
        getRun: () => Effect.succeed(null),
        listSucceededUnitIds: () => Effect.succeed([]),
        markRunDispatched: () => Effect.void,
        setRunMetadata: () => Effect.void,
        setTotalDispatched: () => Effect.void,
        startRun: () => Effect.die("not used"),
        startRunWithParams: () => Effect.die("not used"),
      }),
    ),
    Layer.succeed(
      UnitTracker,
      UnitTracker.of({
        claimUnit: () => Effect.succeed({ outcome: "claimed" }),
        createUnits: () => Effect.void,
        getUnitStatus: () => Effect.succeed("pending"),
        markEnqueueFailures: () => Effect.void,
        transitionUnit: () => Effect.succeed({ isComplete: true }),
      }),
    ),
  );
}

function makeRun(overrides: {
  completedAt: Date;
  rowsWritten: number;
  startedAt: Date;
}) {
  return {
    completedAt: overrides.completedAt,
    errors: [],
    id: "run-old",
    itemsFailed: 0,
    itemsProcessed: 5,
    rowsWritten: overrides.rowsWritten,
    source: "pokegym-articles",
    startedAt: overrides.startedAt,
    status: "completed" as const,
  };
}

describe("WorkOrchestrator", () => {
  it("logs a zero-output warning when the final unit completes with zero rows written", async () => {
    const now = Date.now();
    const recentRuns = [1, 2, 3].map((daysAgo) => {
      const at = new Date(now - daysAgo * 24 * 60 * 60 * 1000);
      return makeRun({
        completedAt: at,
        rowsWritten: 0,
        startedAt: new Date(at.getTime() - 60_000),
      });
    });
    const logs = captureLogs();
    const layers = makeLayers({ recentRuns, rowsWritten: 0 });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* WorkOrchestrator;
        return yield* svc.work("pokegym-articles", "run-1", "unit-1", {});
      }).pipe(
        Effect.provide(WorkOrchestratorLive),
        Effect.provide(layers),
        Effect.provide(Logger.replace(Logger.defaultLogger, logs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    expect(result.status).toBe("succeeded");
    expect(logs.entries.find((e) => e.message === "Source completed with zero output")).toBeDefined();
  });

  it("does not log a zero-output warning when the final unit writes rows", async () => {
    const now = Date.now();
    const recentRuns = [makeRun({
      completedAt: new Date(now - 60_000),
      rowsWritten: 2,
      startedAt: new Date(now - 120_000),
    })];
    const logs = captureLogs();
    const layers = makeLayers({ recentRuns, rowsWritten: 2 });

    await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* WorkOrchestrator;
        return yield* svc.work("pokegym-articles", "run-1", "unit-1", {});
      }).pipe(
        Effect.provide(WorkOrchestratorLive),
        Effect.provide(layers),
        Effect.provide(Logger.replace(Logger.defaultLogger, logs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    expect(logs.entries.find((e) => e.message === "Source completed with zero output")).toBeUndefined();
  });
});
