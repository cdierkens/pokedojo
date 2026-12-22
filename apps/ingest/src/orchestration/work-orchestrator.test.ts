import type { IngestRun, Source } from "@pokedojo/ingest-framework";

import {
  RunCompletion,
  RunStore,
  UnitTracker,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Context, Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { makeSourceRegistry } from "../sources/registry.js";
import {
  computeWatermarkForRun,
  WorkOrchestrator,
  WorkOrchestratorLive,
} from "./work-orchestrator.js";

function makeLayers(opts: {
  work: Source["work"];
}) {
  const markRunCompleteCalls: string[] = [];
  const transitions: { rowsWritten?: number; status: string }[] = [];
  const source: Source = {
    discover: () => Effect.die("not used"),
    displayName: "PokéGym",
    name: "pokegym-articles",
    work: opts.work,
  };

  return {
    layers: Layer.mergeAll(
      makeSourceRegistry({ "pokegym-articles": source }),
      Layer.succeed(
        RunCompletion,
        RunCompletion.of({
          completeRun: () => Effect.void,
          markRunComplete: (runId) =>
            Effect.sync(() => {
              markRunCompleteCalls.push(runId);
            }),
        }),
      ),
      Layer.succeed(
        RunStore,
        RunStore.of({
          createCompletedRun: () => Effect.die("not used"),
          failRun: () => Effect.void,
          findStaleRuns: () => Effect.succeed([]),
          getLastCompletedRun: () => Effect.succeed(null),
          getLastCompletedRunWithWatermark: () => Effect.succeed(null),
          getLastRun: () => Effect.succeed(null),
          getRecentRuns: () => Effect.succeed([]),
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
          transitionUnit: (_runId, _unitId, result) =>
            Effect.sync(() => {
              transitions.push({
                rowsWritten: result.rowsWritten,
                status: result.status,
              });
              return { isComplete: true };
            }),
        }),
      ),
    ),
    markRunCompleteCalls,
    transitions,
  };
}

function makeRun(overrides: Partial<IngestRun> = {}): IngestRun {
  return {
    completedAt: null,
    errors: [],
    id: "current-run",
    itemsFailed: 0,
    itemsProcessed: 0,
    source: "test-source",
    startedAt: new Date("2026-01-02T00:00:00.000Z"),
    status: "dispatched",
    totalDispatched: 1,
    ...overrides,
  };
}

function makeRunStore(overrides: {
  readonly lastCompletedRun?: IngestRun | null;
  readonly lastCompletedRunWithWatermark?: IngestRun | null;
  readonly lookupCalls?: {
    excludeRunId?: string;
    source: string;
  }[];
  readonly run?: IngestRun | null;
  readonly succeededIds?: readonly string[];
}): Context.Tag.Service<typeof RunStore> {
  const run = overrides.run === undefined ? makeRun() : overrides.run;
  const lastCompletedRun = overrides.lastCompletedRun ?? null;
  const lastCompletedRunWithWatermark =
    overrides.lastCompletedRunWithWatermark === undefined
      ? lastCompletedRun
      : overrides.lastCompletedRunWithWatermark;
  const succeededIds = overrides.succeededIds ?? [];
  return {
    createCompletedRun: () => Effect.die("not used"),
    failRun: () => Effect.void,
    findStaleRuns: () => Effect.succeed([]),
    getLastCompletedRun: () => Effect.succeed(lastCompletedRun),
    getLastCompletedRunWithWatermark: (source, excludeRunId) => {
      overrides.lookupCalls?.push({ excludeRunId, source });
      return Effect.succeed(lastCompletedRunWithWatermark);
    },
    getLastRun: () => Effect.succeed(null),
    getRecentRuns: () => Effect.succeed([]),
    getRun: () => Effect.succeed(run),
    listSucceededUnitIds: () => Effect.succeed(succeededIds),
    markRunDispatched: () => Effect.void,
    setRunMetadata: () => Effect.void,
    setTotalDispatched: () => Effect.void,
    startRun: () => Effect.die("not used"),
    startRunWithParams: () => Effect.die("not used"),
  };
}

describe("computeWatermarkForRun", () => {
  it("passes the previous completed run's watermark separately from the current run", async () => {
    let receivedPreviousWatermark: Record<string, unknown> | undefined;
    const source: Source = {
      computeWatermark: (ctx) => {
        receivedPreviousWatermark = ctx.previousWatermark;
        return Effect.succeed({
          processedIds: ["previous", ...ctx.succeededIds],
          syncedAt: "2026-01-02T00:00:00.000Z",
        });
      },
      discover: () => Effect.succeed([]),
      displayName: "Test",
      name: "test-source",
      work: () => Effect.succeed({ rowsWritten: 0 }),
    };
    const lookupCalls: { excludeRunId?: string; source: string }[] = [];
    const runStore = makeRunStore({
      lastCompletedRun: makeRun({
        id: "previous-run",
        status: "completed",
        watermark: { processedIds: ["previous"], syncedAt: "2026-01-01T00:00:00.000Z" },
      }),
      lookupCalls,
      succeededIds: ["current"],
    });

    const watermark = await Effect.runPromise(
      computeWatermarkForRun(source, "current-run", runStore),
    );

    expect(lookupCalls).toEqual([
      { excludeRunId: "current-run", source: "test-source" },
    ]);
    expect(receivedPreviousWatermark).toEqual({
      processedIds: ["previous"],
      syncedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(watermark).toEqual({
      processedIds: ["previous", "current"],
      syncedAt: "2026-01-02T00:00:00.000Z",
    });
  });

  it("skips a prior completed run with no watermark and keeps the last accumulated watermark", async () => {
    let receivedPreviousWatermark: Record<string, unknown> | undefined;
    const source: Source = {
      computeWatermark: (ctx) => {
        receivedPreviousWatermark = ctx.previousWatermark;
        return Effect.succeed({
          processedIds: [...ctx.succeededIds],
          syncedAt: "2026-01-02T00:00:00.000Z",
        });
      },
      discover: () => Effect.succeed([]),
      displayName: "Test",
      name: "test-source",
      work: () => Effect.succeed({ rowsWritten: 0 }),
    };
    const runStore = makeRunStore({
      lastCompletedRun: makeRun({
        id: "swept-run",
        status: "completed_with_errors",
        watermark: undefined,
      }),
      lastCompletedRunWithWatermark: makeRun({
        id: "earlier-run",
        status: "completed",
        watermark: {
          processedIds: ["accumulated"],
          syncedAt: "2026-01-01T00:00:00.000Z",
        },
      }),
      succeededIds: ["current"],
    });

    await Effect.runPromise(computeWatermarkForRun(source, "current-run", runStore));

    expect(receivedPreviousWatermark).toEqual({
      processedIds: ["accumulated"],
      syncedAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("passes undefined previousWatermark when there is no completed run", async () => {
    let receivedPreviousWatermark: Record<string, unknown> | undefined = { stale: true };
    const source: Source = {
      computeWatermark: (ctx) => {
        receivedPreviousWatermark = ctx.previousWatermark;
        return Effect.succeed({ processedIds: [...ctx.succeededIds] });
      },
      discover: () => Effect.succeed([]),
      displayName: "Test",
      name: "test-source",
      work: () => Effect.succeed({ rowsWritten: 0 }),
    };
    const runStore = makeRunStore({ succeededIds: ["first"] });

    await Effect.runPromise(computeWatermarkForRun(source, "current-run", runStore));

    expect(receivedPreviousWatermark).toBeUndefined();
  });
});

describe("WorkOrchestrator", () => {
  it("completes the run when the final unit succeeds", async () => {
    const { layers, markRunCompleteCalls, transitions } = makeLayers({
      work: () => Effect.succeed({ rowsWritten: 2 }),
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* WorkOrchestrator;
        return yield* svc.work("pokegym-articles", "run-1", "unit-1", {});
      }).pipe(
        Effect.provide(WorkOrchestratorLive),
        Effect.provide(layers),
      ),
    );

    expect(result.status).toBe("succeeded");
    expect(transitions).toEqual([{ rowsWritten: 2, status: "succeeded" }]);
    expect(markRunCompleteCalls).toEqual(["run-1"]);
  });

  it("completes the run when the final unit fails", async () => {
    const { layers, markRunCompleteCalls, transitions } = makeLayers({
      work: () => Effect.fail(new WorkError("source rejected the unit")),
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* WorkOrchestrator;
        return yield* svc.work("pokegym-articles", "run-1", "unit-1", {});
      }).pipe(
        Effect.provide(WorkOrchestratorLive),
        Effect.provide(layers),
      ),
    );

    expect(result.status).toBe("failed");
    expect(transitions).toEqual([{ rowsWritten: undefined, status: "failed" }]);
    expect(markRunCompleteCalls).toEqual(["run-1"]);
  });
});
