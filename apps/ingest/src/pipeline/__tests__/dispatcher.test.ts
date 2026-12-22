import type { Context } from "effect";

import {
  PipelineRunTracker,
  RunCompletion,
  RunStore,
  SourceMutex,
} from "@pokedojo/ingest-framework";
import { Effect, Layer } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { RawItemRow } from "../../bigquery/schema.js";

import { TransformerBQReader } from "../../transform/transformer-runner.js";
import { dispatchPipeline, PipelineEnqueueError, PipelineTaskDispatcher } from "../pipeline-dispatcher.js";
import { makePipelineRegistry, PipelineRegistry } from "../registry.js";
import { fakeIngestRun, fakeRawItemRow } from "./_helpers.js";

const mockSourceMutex = (overrides: Partial<Context.Tag.Service<typeof SourceMutex>> = {}) =>
  Layer.succeed(
    SourceMutex,
    SourceMutex.of({
      failRun: () => Effect.succeed(undefined),
      getActiveRun: () => Effect.succeed(null),
      startRunAtomic: () => Effect.succeed(fakeIngestRun()),
      ...overrides,
    }),
  );

const mockRunStore = (overrides: Partial<Context.Tag.Service<typeof RunStore>> = {}) =>
  Layer.succeed(
    RunStore,
    RunStore.of({
      createCompletedRun: () => Effect.succeed(fakeIngestRun()),
      failRun: () => Effect.succeed(undefined),
      findStaleRuns: () => Effect.succeed([]),
      getLastCompletedRun: () => Effect.succeed(null),
      getLastCompletedRunWithWatermark: () => Effect.succeed(null),
      getLastRun: () => Effect.succeed(null),
      getLatestRun: () => Effect.succeed(null),
      getRun: () => Effect.succeed(null),
      listSucceededUnitIds: () => Effect.succeed([]),
      markRunDispatched: () => Effect.succeed(undefined),
      setRunMetadata: () => Effect.succeed(undefined),
      setTotalDispatched: () => Effect.succeed(undefined),
      startRun: () => Effect.succeed(fakeIngestRun()),
      startRunWithParams: () => Effect.succeed(fakeIngestRun()),
      ...overrides,
    }),
  );

const mockRunCompletion = (overrides: Partial<Context.Tag.Service<typeof RunCompletion>> = {}) =>
  Layer.succeed(
    RunCompletion,
    RunCompletion.of({
      completeRun: () => Effect.succeed(undefined),
      markRunComplete: () => Effect.succeed(undefined),
      ...overrides,
    }),
  );

const mockPipelineRunTracker = (overrides: Partial<Context.Tag.Service<typeof PipelineRunTracker>> = {}) =>
  Layer.succeed(
    PipelineRunTracker,
    PipelineRunTracker.of({
      completeUnitAndChain: () => Effect.succeed({ hasFailures: false, isRunComplete: false }),
      createPipelineRun: () => Effect.succeed(undefined),
      failUnit: () => Effect.succeed({ hasFailures: true, isRunComplete: false }),
      findOrphanedUnits: () => Effect.succeed([]),
      ...overrides,
    }),
  );

const mockBQReader = (items: readonly RawItemRow[] = []) =>
  Layer.succeed(
    TransformerBQReader,
    TransformerBQReader.of({
      queryForPipeline: () => Effect.succeed(items),
    }),
  );

const mockTaskDispatcher = (enqueued: { itemId: string; passIndex: number }[] = []) =>
  Layer.succeed(
    PipelineTaskDispatcher,
    PipelineTaskDispatcher.of({
      enqueue: (payload) =>
        Effect.sync(() => {
          enqueued.push({ itemId: payload.itemId, passIndex: payload.passIndex });
        }),
    }),
  );

const mockRegistryLayer = Layer.succeed(
  PipelineRegistry,
  makePipelineRegistry(),
);

describe("dispatchPipeline", () => {
  it("returns zero dispatched when BQ returns no items", async () => {
    const layers = Layer.mergeAll(
      mockSourceMutex(),
      mockRunStore(),
      mockRunCompletion(),
      mockPipelineRunTracker(),
      mockBQReader([]),
      mockTaskDispatcher(),
      mockRegistryLayer,
    );

    const result = await Effect.runPromise(
      dispatchPipeline("decision-trainer").pipe(Effect.provide(layers)),
    );

    expect(result.dispatched).toBe(0);
    expect(result.itemCount).toBe(0);
    expect(result.pipeline).toBe("decision-trainer");
  });

  it("creates pipeline run and enqueues pass-0 tasks for each item", async () => {
    const fakeItems: RawItemRow[] = [
      fakeRawItemRow({ source_item_id: "video-1", title: "VOD 1" }),
      fakeRawItemRow({ source_item_id: "video-2", title: "VOD 2" }),
    ];
    const enqueued: { itemId: string; passIndex: number }[] = [];

    const createPipelineRun = vi.fn(() => Effect.succeed(undefined));
    const layers = Layer.mergeAll(
      mockSourceMutex(),
      mockRunStore(),
      mockRunCompletion(),
      mockPipelineRunTracker({ createPipelineRun }),
      mockBQReader(fakeItems),
      mockTaskDispatcher(enqueued),
      mockRegistryLayer,
    );

    const result = await Effect.runPromise(
      dispatchPipeline("decision-trainer").pipe(Effect.provide(layers)),
    );

    expect(result.dispatched).toBe(2);
    expect(result.itemCount).toBe(2);
    expect(enqueued).toHaveLength(2);
    expect(enqueued[0]).toEqual({ itemId: "video-1", passIndex: 0 });
    expect(enqueued[1]).toEqual({ itemId: "video-2", passIndex: 0 });
    expect(createPipelineRun).toHaveBeenCalledWith({
      itemIds: ["video-1", "video-2"],
      pipeline: "decision-trainer",
      runId: "run-1",
    });
  });

  it("counts enqueue failures without crashing dispatch", async () => {
    const fakeItems: RawItemRow[] = [
      fakeRawItemRow({ source_item_id: "v-1" }),
      fakeRawItemRow({ source_item_id: "v-2" }),
    ];

    let callCount = 0;
    const taskDispatcherLayer = Layer.succeed(
      PipelineTaskDispatcher,
      PipelineTaskDispatcher.of({
        enqueue: (_payload) => {
          callCount++;
          if (callCount === 1) {
            return Effect.fail(
              new PipelineEnqueueError({
                message: "timeout",
                payload: _payload,
              }),
            );
          }
          return Effect.succeed(undefined);
        },
      }),
    );

    const layers = Layer.mergeAll(
      mockSourceMutex(),
      mockRunStore(),
      mockRunCompletion(),
      mockPipelineRunTracker(),
      mockBQReader(fakeItems),
      taskDispatcherLayer,
      mockRegistryLayer,
    );

    const result = await Effect.runPromise(
      dispatchPipeline("decision-trainer").pipe(Effect.provide(layers)),
    );

    expect(result.dispatched).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors).toHaveLength(1);
  });

  it("fails when pipeline is not registered", async () => {
    const layers = Layer.mergeAll(
      mockSourceMutex(),
      mockRunStore(),
      mockRunCompletion(),
      mockPipelineRunTracker(),
      mockBQReader([]),
      mockTaskDispatcher(),
      mockRegistryLayer,
    );

    const exit = await Effect.runPromiseExit(
      dispatchPipeline("nonexistent-pipeline").pipe(Effect.provide(layers)),
    );

    expect(exit._tag).toBe("Failure");
    expect(JSON.stringify(exit)).toContain("PipelineNotRegisteredError");
  });
});
