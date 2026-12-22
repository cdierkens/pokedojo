import type { IngestRun, Source } from "@pokedojo/ingest-framework";

import { RunStore } from "@pokedojo/ingest-framework";
import { Context, Effect } from "effect";
import { describe, expect, it } from "vitest";

import { computeWatermarkForRun } from "./work-orchestrator.js";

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
    getLatestRun: () => Effect.succeed(null),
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
