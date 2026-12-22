import type { IngestRun, Source, WorkResult } from "@pokedojo/ingest-framework";

import {
  BatchLoader,
  DiscoverError,
  RunCompletion,
  RunStore,
  RunTrackerError,
  SourceMutex,
  type TrackerError,
  UnitTracker,
} from "@pokedojo/ingest-framework";
import { Effect, HashMap, Layer, Logger, LogLevel } from "effect";
import { describe, expect, it } from "vitest";

import { Dispatcher } from "../services/dispatcher.js";
import { makeSourceRegistry } from "../sources/registry.js";
import { DispatchOrchestrator, DispatchOrchestratorLive } from "./dispatch-orchestrator.js";

function buildLayers(opts: {
  discover: Source["discover"];
  recentRuns?: readonly IngestRun[];
  recentRunsError?: TrackerError;
  sourceName?: string;
}) {
  const sourceName = opts.sourceName ?? "tcgdex";
  const source: Source = {
    discover: opts.discover,
    displayName: "TCGdex",
    name: sourceName,
    work: (): Effect.Effect<WorkResult, never> => Effect.die("work not used"),
  };

  const failCalls: string[][] = [];
  const failRun = (_runId: string, errors: readonly string[]) =>
    Effect.sync(() => {
      failCalls.push([...errors]);
    });

  const layers = Layer.mergeAll(
    makeSourceRegistry({ [sourceName]: source }),
    Layer.succeed(
      SourceMutex,
      SourceMutex.of({
        failRun,
        getActiveRun: () => Effect.succeed(null),
        startRunAtomic: () => Effect.succeed(makeRun({ source: sourceName })),
      }),
    ),
    Layer.succeed(
      RunStore,
      RunStore.of({
        createCompletedRun: () => Effect.succeed(makeRun({ source: sourceName })),
        failRun,
        findStaleRuns: () => Effect.succeed([]),
        getLastCompletedRun: () => Effect.succeed(null),
        getLastRun: () => Effect.succeed(null),
        getRecentRuns: () =>
          opts.recentRunsError
            ? Effect.fail(opts.recentRunsError)
            : Effect.succeed(opts.recentRuns ?? []),
        getRun: () => Effect.succeed(null),
        listSucceededUnitIds: () => Effect.succeed([]),
        markRunDispatched: () => Effect.void,
        setRunMetadata: () => Effect.void,
        setTotalDispatched: () => Effect.void,
        startRun: () => Effect.succeed(makeRun({ source: sourceName })),
        startRunWithParams: () => Effect.succeed(makeRun({ source: sourceName })),
      }),
    ),
    Layer.succeed(RunCompletion, RunCompletion.of({
      completeRun: () => Effect.void,
      markRunComplete: () => Effect.void,
    })),
    Layer.succeed(UnitTracker, UnitTracker.of({
      claimUnit: () => Effect.die("not used"),
      createUnits: () => Effect.void,
      getUnitStatus: () => Effect.die("not used"),
      markEnqueueFailures: () => Effect.void,
      transitionUnit: () => Effect.die("not used"),
    })),
    Layer.succeed(Dispatcher, Dispatcher.of({
      dispatch: () => Effect.die("dispatch not used"),
    })),
    Layer.succeed(BatchLoader, BatchLoader.of({
      loadItems: () => Effect.die("loadItems not used"),
    })),
  );

  return { failCalls, layers };
}

function makeRun(overrides: Partial<IngestRun> = {}): IngestRun {
  return {
    completedAt: null,
    errors: [],
    id: "tcgdex-run",
    itemsFailed: 0,
    itemsProcessed: 0,
    source: "tcgdex",
    startedAt: new Date(),
    status: "dispatching",
    ...overrides,
  };
}

describe("DispatchOrchestrator.dispatch", () => {
  it("records the real discover error on the run instead of a generic message", async () => {
    const { failCalls, layers } = buildLayers({
      discover: () =>
        Effect.fail(new DiscoverError({ message: "Failed to discover cards: fetch failed", source: "tcgdex" })),
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* DispatchOrchestrator;
        return yield* svc.dispatch("tcgdex", {}).pipe(Effect.either);
      }).pipe(
        Effect.provide(DispatchOrchestratorLive),
        Effect.provide(layers),
      ),
    );

    expect(result._tag).toBe("Left");
    expect(failCalls).toHaveLength(1);
    const recorded = failCalls[0]?.join("; ") ?? "";
    expect(recorded).toContain("DiscoverError");
    expect(recorded).toContain("fetch failed");
    expect(recorded).not.toContain("Dispatch fiber crashed before completion");
  });

  it("logs a warning when units finish without writing rows", async () => {
    const now = Date.now();
    const zeroRuns = [1, 2, 3].map((daysAgo) =>
      makeRun({
        completedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000),
        itemsProcessed: 5,
        rowsWritten: 0,
        source: "pokegym-articles",
        startedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000 - 60_000),
        status: "completed",
      }),
    );
    const logs = captureLogs();
    const { layers } = buildLayers({
      discover: () => Effect.succeed([]),
      recentRuns: zeroRuns,
      sourceName: "pokegym-articles",
    });

    await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* DispatchOrchestrator;
        return yield* svc.dispatch("pokegym-articles", {});
      }).pipe(
        Effect.provide(DispatchOrchestratorLive),
        Effect.provide(layers),
        Effect.provide(Logger.replace(Logger.defaultLogger, logs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    expect(logs.entries.find((e) => e.message === "Source completed with zero output")).toBeDefined();
  });

  it("does not log a warning before the zero-output threshold is reached", async () => {
    const now = Date.now();
    const zeroRuns = [1, 2].map((daysAgo) =>
      makeRun({
        completedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000),
        itemsProcessed: 5,
        rowsWritten: 0,
        source: "pokegym-articles",
        startedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000 - 60_000),
        status: "completed",
      }),
    );
    const logs = captureLogs();
    const { layers } = buildLayers({
      discover: () => Effect.succeed([]),
      recentRuns: zeroRuns,
      sourceName: "pokegym-articles",
    });

    await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* DispatchOrchestrator;
        return yield* svc.dispatch("pokegym-articles", {});
      }).pipe(
        Effect.provide(DispatchOrchestratorLive),
        Effect.provide(layers),
        Effect.provide(Logger.replace(Logger.defaultLogger, logs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    expect(logs.entries.find((e) => e.message === "Source completed with zero output")).toBeUndefined();
  });

  it("logs an alertable warning when a required-output source completes with no output", async () => {
    const now = Date.now();
    const zeroRuns = [1, 2, 3].map((daysAgo) =>
      makeRun({
        completedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000),
        itemsProcessed: 0,
        source: "twitter",
        startedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000 - 60_000),
        status: "completed",
      }),
    );
    const logs = captureLogs();
    const { layers } = buildLayers({
      discover: () => Effect.succeed([]),
      recentRuns: zeroRuns,
      sourceName: "twitter",
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* DispatchOrchestrator;
        return yield* svc.dispatch("twitter", {});
      }).pipe(
        Effect.provide(DispatchOrchestratorLive),
        Effect.provide(layers),
        Effect.provide(Logger.replace(Logger.defaultLogger, logs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    expect(result.discovered).toBe(0);
    const warning = logs.entries.find((e) => e.message === "Source completed with zero output");
    expect(warning).toBeDefined();
    expect(warning?.annotations.source).toBe("twitter");
    expect(warning?.annotations.consecutiveZeroRuns).toBe(3);
  });

  it("still completes the dispatch when the zero-output diagnostic read fails", async () => {
    const { layers } = buildLayers({
      discover: () => Effect.succeed([]),
      recentRunsError: new RunTrackerError({
        message: "diagnostic read failed",
        operation: "getRecentRuns",
      }),
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* DispatchOrchestrator;
        return yield* svc.dispatch("tcgdex", {});
      }).pipe(
        Effect.provide(DispatchOrchestratorLive),
        Effect.provide(layers),
      ),
    );

    expect(result.discovered).toBe(0);
    expect(result.runId).toBe("tcgdex-run");
  });

  it("does not log a zero-output warning for intentionally quiet sources", async () => {
    const now = Date.now();
    const zeroRuns = [1, 2, 3].map((daysAgo) =>
      makeRun({
        completedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000),
        itemsProcessed: 0,
        source: "tcgdex",
        startedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000 - 60_000),
        status: "completed",
      }),
    );
    const logs = captureLogs();
    const { layers } = buildLayers({
      discover: () => Effect.succeed([]),
      recentRuns: zeroRuns,
      sourceName: "tcgdex",
    });

    await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* DispatchOrchestrator;
        return yield* svc.dispatch("tcgdex", {});
      }).pipe(
        Effect.provide(DispatchOrchestratorLive),
        Effect.provide(layers),
        Effect.provide(Logger.replace(Logger.defaultLogger, logs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    expect(logs.entries.find((e) => e.message === "Source completed with zero output")).toBeUndefined();
  });
});

function captureLogs() {
  const entries: { annotations: Record<string, unknown>; message: string }[] = [];
  const logger = Logger.make(({ annotations, message }) => {
    const flat: Record<string, unknown> = {};
    for (const [k, v] of HashMap.toEntries(annotations)) flat[k] = v;
    entries.push({ annotations: flat, message: String(message) });
  });
  return { entries, logger };
}
