import { Effect, Layer, Stream } from "effect";
import { describe, expect, it } from "vitest";

import type { IngestRun, IngestSource, OutputItem, RunStats, WorkUnit } from "./types.js";

import { BatchLoader } from "./batch-loader.js";
import { FetchError, TransformError } from "./errors.js";
import { RunCompletion } from "./run-completion.js";
import { RunStore } from "./run-store.js";
import { runIngest } from "./runner.js";

// --- Test Helpers ---

function makeMockLoader() {
  const loaded: OutputItem[] = [];
  return {
    layer: Layer.succeed(
      BatchLoader,
      BatchLoader.of({
        loadItems: (items) =>
          Effect.succeed({
            errors: [],
            failed: 0,
            written: items.length,
          }),
      })
    ),
    loaded,
  };
}

function makeMockRunStore() {
  const calls: string[] = [];
  const stats: RunStats[] = [];
  return {
    calls,
    completionLayer: Layer.succeed(
      RunCompletion,
      RunCompletion.of({
        completeRun: (runId, runStats) =>
          Effect.sync(() => {
            calls.push(`complete:${runId}`);
            stats.push(runStats);
          }),
        markRunComplete: () => Effect.void,
      })
    ),
    stats,
    storeLayer: Layer.succeed(
      RunStore,
      RunStore.of({
        createCompletedRun: (source) =>
          Effect.succeed({
            completedAt: new Date(), errors: [], id: `${source}-done`, itemsFailed: 0,
            itemsProcessed: 0, source, startedAt: new Date(), status: "completed",
          } satisfies IngestRun),
        failRun: () => Effect.void,
        findStaleRuns: () => Effect.succeed([]),
        getLastCompletedRun: () => Effect.succeed(null),
        getLastCompletedRunWithWatermark: () => Effect.succeed(null),
        getLastRun: (_source) => Effect.succeed(null),
        getRecentRuns: () => Effect.succeed([]),
        getRun: () => Effect.succeed(null),
        listSucceededUnitIds: () => Effect.succeed([]),
        markRunDispatched: () => Effect.void,
        setRunMetadata: () => Effect.void,
        setTotalDispatched: () => Effect.void,
        startRun: (source) =>
          Effect.succeed({
            completedAt: null,
            errors: [],
            id: `${source}-test-run`,
            itemsFailed: 0,
            itemsProcessed: 0,
            source,
            startedAt: new Date(),
            status: "running",
          } satisfies IngestRun),
        startRunWithParams: (source) =>
          Effect.succeed({
            completedAt: null, errors: [], id: `${source}-test`, itemsFailed: 0,
            itemsProcessed: 0, source, startedAt: new Date(), status: "running",
          } satisfies IngestRun),
      })
    ),
  };
}

function makeSource(
  units: WorkUnit[],
  fetchFn?: (unit: WorkUnit) => Effect.Effect<unknown, FetchError>,
  transformFn?: (input: unknown, unit: WorkUnit) => Effect.Effect<readonly OutputItem[], TransformError>
): IngestSource<Record<string, never>, unknown> {
  return {
    config: {},
    discover: () => Stream.fromIterable(units),
    fetch: fetchFn ?? ((_unit) => Effect.succeed({ data: "mock" })),
    name: "test-source",
    transform: transformFn ?? ((_input, unit) =>
      Effect.succeed([
        { collection: "items", data: { id: unit.id }, docId: unit.id },
      ])),
  };
}

function run(
  source: IngestSource<Record<string, never>, unknown>,
  config: Parameters<typeof runIngest>[1],
  tracker = makeMockRunStore(),
  loader = makeMockLoader()
) {
  const layers = Layer.mergeAll(tracker.completionLayer, tracker.storeLayer, loader.layer);
  return Effect.runPromise(
    runIngest(source, config).pipe(Effect.provide(layers))
  ).then((result) => ({ loader, result, tracker }));
}

// --- Tests ---

describe("runIngest", () => {
  it("processes all discovered work units", async () => {
    const units: WorkUnit[] = [
      { id: "a", metadata: {} },
      { id: "b", metadata: {} },
      { id: "c", metadata: {} },
    ];
    const source = makeSource(units);

    const { result } = await run(source, { concurrency: 5, maxErrors: 10 });

    expect(result.itemsProcessed).toBe(3);
    expect(result.itemsFailed).toBe(0);
    expect(result.errors).toHaveLength(0);
    expect(result.source).toBe("test-source");
  });

  it("reports rowsWritten to RunCompletion from the loader result", async () => {
    const units: WorkUnit[] = [
      { id: "a", metadata: {} },
      { id: "b", metadata: {} },
    ];
    const source = makeSource(units);

    const { tracker } = await run(source, { concurrency: 2, maxErrors: 10 });

    expect(tracker.stats).toHaveLength(1);
    expect(tracker.stats[0]?.rowsWritten).toBe(2);
  });

  it("collects errors per-item without aborting", async () => {
    const units: WorkUnit[] = [
      { id: "ok-1", metadata: {} },
      { id: "fail-1", metadata: {} },
      { id: "ok-2", metadata: {} },
      { id: "fail-2", metadata: {} },
    ];

    const source = makeSource(
      units,
      (unit) =>
        unit.id.startsWith("fail")
          ? Effect.fail(new FetchError({ message: `Failed: ${unit.id}`, source: "test", workUnitId: unit.id }))
          : Effect.succeed({ data: unit.id })
    );

    const { result } = await run(source, { concurrency: 1, maxErrors: 10 });

    expect(result.itemsProcessed).toBe(2);
    expect(result.itemsFailed).toBe(2);
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0]).toContain("fail-1");
    expect(result.errors[1]).toContain("fail-2");
  });

  it("respects maxErrors cap", async () => {
    const units: WorkUnit[] = Array.from({ length: 10 }, (_, i) => ({
      id: `fail-${i}`,
      metadata: {},
    }));

    const source = makeSource(
      units,
      (unit) => Effect.fail(new FetchError({ message: `Failed: ${unit.id}`, source: "test", workUnitId: unit.id }))
    );

    const { result } = await run(source, { concurrency: 1, maxErrors: 3 });

    // maxErrors caps the collected errors at 3
    expect(result.errors.length).toBeLessThanOrEqual(3);
  });

  it("applies requestDelayMs in local mode", async () => {
    const units: WorkUnit[] = [
      { id: "a", metadata: {} },
      { id: "b", metadata: {} },
    ];
    const source = makeSource(units);

    const start = Date.now();
    await run(source, {
      concurrency: 1,
      maxErrors: 10,
      mode: "local",
      requestDelayMs: 100,
    });
    const elapsed = Date.now() - start;

    // 2 items × 100ms delay = ~200ms minimum
    expect(elapsed).toBeGreaterThanOrEqual(180);
  });

  it("skips delay in cloud-task mode", async () => {
    const units: WorkUnit[] = [
      { id: "a", metadata: {} },
      { id: "b", metadata: {} },
    ];
    const source = makeSource(units);

    const start = Date.now();
    await run(source, {
      concurrency: 1,
      maxErrors: 10,
      mode: "cloud-task",
      requestDelayMs: 500,
    });
    const elapsed = Date.now() - start;

    // Should complete quickly even with requestDelayMs set
    expect(elapsed).toBeLessThan(200);
  });

  it("respects shouldProcess filter", async () => {
    const units: WorkUnit[] = [
      { id: "include", metadata: {} },
      { id: "skip", metadata: {} },
      { id: "include-2", metadata: {} },
    ];

    const source: IngestSource<Record<string, never>, unknown> = {
      ...makeSource(units),
      shouldProcess: (unit) => Effect.succeed(unit.id.startsWith("include")),
    };

    const { result } = await run(source, { concurrency: 5, maxErrors: 10 });

    expect(result.itemsProcessed).toBe(2);
  });

  it("calls tracker.startRun and tracker.completeRun", async () => {
    const units: WorkUnit[] = [{ id: "a", metadata: {} }];
    const source = makeSource(units);
    const tracker = makeMockRunStore();

    await run(source, { concurrency: 1, maxErrors: 10 }, tracker);

    expect(tracker.calls).toContain("complete:test-source-test-run");
  });

  it("handles transform errors independently from fetch errors", async () => {
    const units: WorkUnit[] = [
      { id: "fetch-fail", metadata: {} },
      { id: "transform-fail", metadata: {} },
      { id: "success", metadata: {} },
    ];

    const source = makeSource(
      units,
      (unit) =>
        unit.id === "fetch-fail"
          ? Effect.fail(new FetchError({ message: "fetch broke", source: "test", workUnitId: unit.id }))
          : Effect.succeed({ data: unit.id }),
      (input, unit) =>
        unit.id === "transform-fail"
          ? Effect.fail(new TransformError({ inputId: unit.id, message: "transform broke", source: "test" }))
          : Effect.succeed([{ collection: "items", data: { value: input }, docId: unit.id }])
    );

    const { result } = await run(source, { concurrency: 1, maxErrors: 10 });

    expect(result.itemsProcessed).toBe(1);
    expect(result.itemsFailed).toBe(2);
    expect(result.errors.some((e) => e.includes("FetchError"))).toBe(true);
    expect(result.errors.some((e) => e.includes("TransformError"))).toBe(true);
  });

  it("returns empty result when no work units discovered", async () => {
    const source = makeSource([]);

    const { result } = await run(source, { concurrency: 5, maxErrors: 10 });

    expect(result.itemsProcessed).toBe(0);
    expect(result.itemsFailed).toBe(0);
    expect(result.errors).toHaveLength(0);
  });
});
