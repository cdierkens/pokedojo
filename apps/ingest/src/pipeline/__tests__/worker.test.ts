import type { Context } from "effect";

import {
  makePipelineUnitId,
  PipelineNotRegisteredError,
  PipelineRunTracker,
  type PipelineTaskPayload,
  RunTracker,
} from "@pokedojo/ingest-framework";
import { Effect, Layer, Schema } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { PassContext } from "../../transform/types.js";

import { ContextResolver } from "../../context/context-resolver.js";
import { geminiCacheStubs } from "../../test-helpers/gemini-stubs.js";
import { TransformerBQReader, TransformerLLM } from "../../transform/transformer-runner.js";
import { makePipelineIntermediatesTest } from "../intermediates.js";
import { PipelineTaskDispatcher } from "../pipeline-dispatcher.js";
import { workPipelineUnit } from "../pipeline-worker.js";
import { PipelineRegistry } from "../registry.js";
import { fakeIngestRun, fakeRawItemRow } from "./_helpers.js";

// ---------------------------------------------------------------------------
// Mock factories
// ---------------------------------------------------------------------------

const mockRunTracker = (overrides: Partial<Context.Tag.Service<typeof RunTracker>> = {}) =>
  Layer.succeed(
    RunTracker,
    RunTracker.of({
      claimUnit: () => Effect.succeed({ outcome: "claimed" }),
      completeRun: () => Effect.succeed(undefined),
      createCompletedRun: () => Effect.succeed(fakeIngestRun()),
      createUnits: () => Effect.succeed(undefined),
      failRun: () => Effect.succeed(undefined),
      getActiveRun: () => Effect.succeed(null),
      getLastCompletedRun: () => Effect.succeed(null),
      getLastRun: () => Effect.succeed(null),
      getRun: () => Effect.succeed(null),
      getUnitStatus: () => Effect.succeed("pending"),
      markEnqueueFailures: () => Effect.succeed(undefined),
      markRunComplete: () => Effect.succeed(undefined),
      markRunDispatched: () => Effect.succeed(undefined),
      setRunMetadata: () => Effect.succeed(undefined),
      setTotalDispatched: () => Effect.succeed(undefined),
      startRun: () => Effect.succeed(fakeIngestRun()),
      startRunAtomic: () => Effect.succeed(fakeIngestRun()),
      startRunWithParams: () => Effect.succeed(fakeIngestRun()),
      transitionUnit: () => Effect.succeed({ isComplete: false }),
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

const mockTaskDispatcher = (enqueued: PipelineTaskPayload[] = []) =>
  Layer.succeed(
    PipelineTaskDispatcher,
    PipelineTaskDispatcher.of({
      enqueue: (payload) =>
        Effect.sync(() => {
          enqueued.push(payload);
        }),
    }),
  );

const mockLLM = () =>
  Layer.succeed(
    TransformerLLM,
    TransformerLLM.of({
      service: {
        ...geminiCacheStubs,
        generateContent: () => Effect.succeed("mocked response"),
        generateJson: () => Effect.succeed({}),
      },
    }),
  );

const mockRegistryWithFakePass = (passOutput: readonly unknown[] = [{ result: "done" }]) => {
  const fakeRegistry: Context.Tag.Service<typeof PipelineRegistry> = {
    resolve: (name) => {
      if (name !== "decision-trainer") {
        return Effect.fail(new PipelineNotRegisteredError({ pipeline: name }));
      }
      return Effect.succeed({
        config: {
          description: "Test",
          inputQuery: () => ({ contentType: "vod_transcript", source: "youtube" }),
          name: "decision-trainer",
          passes: [
            { isFinal: false, name: "extraction", outputTable: "dt_extraction" },
            { isFinal: false, name: "annotation", outputTable: "dt_annotation" },
            { isFinal: true, name: "pro-replay", outputTable: "dt_pro_replay" },
          ],
        },
        passes: [
          { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed(passOutput), name: "extraction", outputSchema: Schema.Unknown },
          { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed(passOutput), name: "annotation", outputSchema: Schema.Unknown },
          { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed(passOutput), name: "pro-replay", outputSchema: Schema.Unknown },
        ],
      });
    },
  };
  return Layer.succeed(PipelineRegistry, PipelineRegistry.of(fakeRegistry));
};

/** No-op ContextResolver for tests that don't need context grounding */
const mockContextResolver = () =>
  Layer.succeed(
    ContextResolver,
    ContextResolver.of({
      cleanup: () => Effect.succeed(undefined),
      resolveContext: () => Effect.succeed({
        cacheName: "test-cache",
        decklistA: { cards: [], player: "Player A" },
        decklistB: { cards: [], player: "Player B" },
      }),
    }),
  );

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("workPipelineUnit", () => {
  it("processes pass-0: reads BQ, executes, writes intermediate, enqueues next", async () => {
    const enqueued: PipelineTaskPayload[] = [];
    const { layer: intermediatesLayer, store } = makePipelineIntermediatesTest();

    const fakeItems: RawItemRow[] = [
      fakeRawItemRow({ source_item_id: "video-1" }),
    ];

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker(),
      mockPipelineRunTracker(),
      mockBQReader(fakeItems),
      mockTaskDispatcher(enqueued),
      mockLLM(),
      mockRegistryWithFakePass([{ decisions: ["attack"] }]),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "video-1",
      passIndex: 0,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    const result = await Effect.runPromise(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(result.status).toBe("succeeded");
    expect(result.passName).toBe("extraction");
    expect(result.childUnitId).toBe(makePipelineUnitId("run-abc", 1, "video-1"));
    expect(store.get("run-abc/extraction/video-1")).toEqual([{ decisions: ["attack"] }]);
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0].passIndex).toBe(1);
    expect(enqueued[0].itemId).toBe("video-1");
  });

  it("processes pass-N: reads from intermediates instead of BQ", async () => {
    const enqueued: PipelineTaskPayload[] = [];
    const { layer: intermediatesLayer, store } = makePipelineIntermediatesTest();
    store.set("run-abc/extraction/video-1", [{ extracted: "data" }]);

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker(),
      mockPipelineRunTracker(),
      mockBQReader([]),
      mockTaskDispatcher(enqueued),
      mockLLM(),
      mockRegistryWithFakePass([{ annotated: true }]),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "video-1",
      passIndex: 1,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    const result = await Effect.runPromise(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(result.status).toBe("succeeded");
    expect(result.passName).toBe("annotation");
    expect(store.get("run-abc/annotation/video-1")).toEqual([{ annotated: true }]);
    expect(enqueued[0].passIndex).toBe(2);
  });

  it("final pass: no child unit, no enqueue", async () => {
    const enqueued: PipelineTaskPayload[] = [];
    const { layer: intermediatesLayer, store } = makePipelineIntermediatesTest();
    store.set("run-abc/annotation/video-1", [{ annotated: "data" }]);

    const completeUnitAndChain = vi.fn(() =>
      Effect.succeed({ hasFailures: false, isRunComplete: true }),
    );

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker(),
      mockPipelineRunTracker({ completeUnitAndChain }),
      mockBQReader([]),
      mockTaskDispatcher(enqueued),
      mockLLM(),
      mockRegistryWithFakePass([{ scenario: "final" }]),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "video-1",
      passIndex: 2,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    const result = await Effect.runPromise(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(result.status).toBe("succeeded");
    expect(result.passName).toBe("pro-replay");
    expect(result.childUnitId).toBeNull();
    expect(result.isRunComplete).toBe(true);
    expect(enqueued).toHaveLength(0);
    expect(completeUnitAndChain).toHaveBeenCalledWith({
      childUnitId: null,
      runId: "run-abc",
      unitId: makePipelineUnitId("run-abc", 2, "video-1"),
    });
  });

  it("final pass: calls publish with outputs when defined", async () => {
    const enqueued: PipelineTaskPayload[] = [];
    const { layer: intermediatesLayer, store } = makePipelineIntermediatesTest();
    store.set("run-abc/annotation/video-1", [{ annotated: "data" }]);

    const published: unknown[] = [];
    const fakeRegistry: Context.Tag.Service<typeof PipelineRegistry> = {
      resolve: (name) => {
        if (name !== "decision-trainer") {
          return Effect.fail(new PipelineNotRegisteredError({ pipeline: name }));
        }
        return Effect.succeed({
          config: {
            description: "Test",
            inputQuery: () => ({ contentType: "vod_transcript", source: "youtube" }),
            name: "decision-trainer",
            passes: [
              { isFinal: false, name: "extraction", outputTable: "dt_extraction" },
              { isFinal: false, name: "annotation", outputTable: "dt_annotation" },
              { isFinal: true, name: "pro-replay", outputTable: "dt_pro_replay" },
            ],
          },
          passes: [
            { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed([]), name: "extraction", outputSchema: Schema.Unknown },
            { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed([]), name: "annotation", outputSchema: Schema.Unknown },
            { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed([{ scenario: "s1" }, { scenario: "s2" }]), name: "pro-replay", outputSchema: Schema.Unknown },
          ],
          publish: (outputs: readonly unknown[]) => {
            published.push(...outputs);
            return Effect.succeed(undefined);
          },
        });
      },
    };

    const completeUnitAndChain = vi.fn(() =>
      Effect.succeed({ hasFailures: false, isRunComplete: true }),
    );

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker(),
      mockPipelineRunTracker({ completeUnitAndChain }),
      mockBQReader([]),
      mockTaskDispatcher(enqueued),
      mockLLM(),
      Layer.succeed(PipelineRegistry, PipelineRegistry.of(fakeRegistry)),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "video-1",
      passIndex: 2,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    const result = await Effect.runPromise(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(result.status).toBe("succeeded");
    expect(published).toEqual([{ scenario: "s1" }, { scenario: "s2" }]);
  });

  it("returns already_processed when unit was already terminal", async () => {
    const { layer: intermediatesLayer } = makePipelineIntermediatesTest();

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker({ claimUnit: () => Effect.succeed({ outcome: "already_terminal" }) }),
      mockPipelineRunTracker(),
      mockBQReader([]),
      mockTaskDispatcher(),
      mockLLM(),
      mockRegistryWithFakePass(),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "video-1",
      passIndex: 0,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    const result = await Effect.runPromise(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(result.status).toBe("already_processed");
  });

  it("populates passOutputs with all prior pass intermediates for downstream passes", async () => {
    const enqueued: PipelineTaskPayload[] = [];
    const { layer: intermediatesLayer, store } = makePipelineIntermediatesTest();

    // Seed intermediates from pass-0 (extraction) and pass-1 (annotation)
    store.set("run-abc/extraction/video-1", [{ source_item_id: "video-1", turns: ["t1"] }]);
    store.set("run-abc/annotation/video-1", [{ key_decision_points: ["kd1"], source_item_id: "video-1" }]);

    // Capture the context passed to the pass execute function
    let capturedCtx: null | PassContext = null;
    const fakeRegistry: Context.Tag.Service<typeof PipelineRegistry> = {
      resolve: (name) => {
        if (name !== "decision-trainer") {
          return Effect.fail(new PipelineNotRegisteredError({ pipeline: name }));
        }
        return Effect.succeed({
          config: {
            description: "Test",
            inputQuery: () => ({ contentType: "vod_transcript", source: "youtube" }),
            name: "decision-trainer",
            passes: [
              { isFinal: false, name: "extraction", outputTable: "dt_extraction" },
              { isFinal: false, name: "annotation", outputTable: "dt_annotation" },
              { isFinal: true, name: "pro-replay", outputTable: "dt_pro_replay" },
            ],
          },
          passes: [
            { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed([]), name: "extraction", outputSchema: Schema.Unknown },
            { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed([]), name: "annotation", outputSchema: Schema.Unknown },
            {
              execute: (_input: readonly unknown[], ctx: PassContext) => {
                capturedCtx = ctx;
                return Effect.succeed([{ scenario: "built" }]);
              },
              name: "pro-replay",
              outputSchema: Schema.Unknown,
            },
          ],
        });
      },
    };

    const completeUnitAndChain = vi.fn(() =>
      Effect.succeed({ hasFailures: false, isRunComplete: true }),
    );

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker(),
      mockPipelineRunTracker({ completeUnitAndChain }),
      mockBQReader([]),
      mockTaskDispatcher(enqueued),
      mockLLM(),
      Layer.succeed(PipelineRegistry, PipelineRegistry.of(fakeRegistry)),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "video-1",
      passIndex: 2,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    const result = await Effect.runPromise(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(result.status).toBe("succeeded");
    expect(capturedCtx).not.toBeNull();
    // passOutputs should contain extraction data (pass-0)
    expect(capturedCtx!.passOutputs.extraction).toEqual([{ source_item_id: "video-1", turns: ["t1"] }]);
    // passOutputs should NOT contain annotation (that's the direct input, not passOutputs)
    // or it could contain both — depends on design. At minimum, extraction must be there.
  });

  // ---------------------------------------------------------------------------
  // Context Grounding Tests
  // ---------------------------------------------------------------------------

  it("resolves context grounding and injects cacheName into PassContext", async () => {
    const enqueued: PipelineTaskPayload[] = [];
    const { layer: intermediatesLayer } = makePipelineIntermediatesTest();

    const fakeItems: RawItemRow[] = [
      fakeRawItemRow({ source_item_id: "video-1", title: "Tord Reklev vs Andrew Hedrick | NAIC 2024 Finals" }),
    ];

    let capturedCtx: null | PassContext = null;
    const resolveHook = vi.fn(() => Effect.succeed("cached-model-123"));
    const cleanupHook = vi.fn(() => Effect.succeed(undefined));

    const fakeRegistry: Context.Tag.Service<typeof PipelineRegistry> = {
      resolve: () =>
        Effect.succeed({
          config: {
            description: "Test",
            inputQuery: () => ({ contentType: "vod_transcript", source: "youtube" }),
            name: "decision-trainer",
            passes: [
              { isFinal: true, name: "extraction", outputTable: "dt_extraction" },
            ],
          },
          contextGrounding: {
            cleanup: cleanupHook,
            resolve: resolveHook,
          },
          passes: [
            {
              execute: (_input: readonly unknown[], ctx: PassContext) => {
                capturedCtx = ctx;
                return Effect.succeed([{ result: "done" }]);
              },
              name: "extraction",
              outputSchema: Schema.Unknown,
            },
          ],
        }),
    };

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker(),
      mockPipelineRunTracker({ completeUnitAndChain: () => Effect.succeed({ hasFailures: false, isRunComplete: true }) }),
      mockBQReader(fakeItems),
      mockTaskDispatcher(enqueued),
      mockLLM(),
      Layer.succeed(PipelineRegistry, PipelineRegistry.of(fakeRegistry)),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "video-1",
      passIndex: 0,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    const result = await Effect.runPromise(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(result.status).toBe("succeeded");
    expect(capturedCtx).not.toBeNull();
    expect(capturedCtx!.cacheName).toBe("cached-model-123");
    expect(resolveHook).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Tord Reklev vs Andrew Hedrick | NAIC 2024 Finals" }),
    );
  });

  it("reuses cached context from intermediates on subsequent passes", async () => {
    const { layer: intermediatesLayer, store } = makePipelineIntermediatesTest();
    // Simulate context already resolved by a prior pass in this run
    store.set("run-abc/_context/video-1", [{ cacheName: "already-cached-456" }]);
    store.set("run-abc/extraction/video-1", [{ extracted: "data" }]);

    let capturedCtx: null | PassContext = null;
    const resolveHook = vi.fn(() => Effect.succeed("should-not-be-called"));

    const fakeRegistry: Context.Tag.Service<typeof PipelineRegistry> = {
      resolve: () =>
        Effect.succeed({
          config: {
            description: "Test",
            inputQuery: () => ({ contentType: "vod_transcript", source: "youtube" }),
            name: "decision-trainer",
            passes: [
              { isFinal: false, name: "extraction", outputTable: "dt_extraction" },
              { isFinal: true, name: "annotation", outputTable: "dt_annotation" },
            ],
          },
          contextGrounding: {
            cleanup: () => Effect.succeed(undefined),
            resolve: resolveHook,
          },
          passes: [
            { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed([]), name: "extraction", outputSchema: Schema.Unknown },
            {
              execute: (_input: readonly unknown[], ctx: PassContext) => {
                capturedCtx = ctx;
                return Effect.succeed([{ annotated: true }]);
              },
              name: "annotation",
              outputSchema: Schema.Unknown,
            },
          ],
        }),
    };

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker(),
      mockPipelineRunTracker({ completeUnitAndChain: () => Effect.succeed({ hasFailures: false, isRunComplete: true }) }),
      mockBQReader([]),
      mockTaskDispatcher(),
      mockLLM(),
      Layer.succeed(PipelineRegistry, PipelineRegistry.of(fakeRegistry)),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "video-1",
      passIndex: 1,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    const result = await Effect.runPromise(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(result.status).toBe("succeeded");
    expect(capturedCtx!.cacheName).toBe("already-cached-456");
    // resolve should NOT have been called since cache was already in intermediates
    expect(resolveHook).not.toHaveBeenCalled();
  });

  it("cleans up context cache when run completes", async () => {
    const { layer: intermediatesLayer, store } = makePipelineIntermediatesTest();
    store.set("run-abc/_context/video-1", [{ cacheName: "cache-to-cleanup" }]);
    store.set("run-abc/extraction/video-1", [{ extracted: "data" }]);

    const cleanupHook = vi.fn(() => Effect.succeed(undefined));

    const fakeRegistry: Context.Tag.Service<typeof PipelineRegistry> = {
      resolve: () =>
        Effect.succeed({
          config: {
            description: "Test",
            inputQuery: () => ({ contentType: "vod_transcript", source: "youtube" }),
            name: "decision-trainer",
            passes: [
              { isFinal: false, name: "extraction", outputTable: "dt_extraction" },
              { isFinal: true, name: "annotation", outputTable: "dt_annotation" },
            ],
          },
          contextGrounding: {
            cleanup: cleanupHook,
            resolve: () => Effect.succeed("cache-to-cleanup"),
          },
          passes: [
            { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed([]), name: "extraction", outputSchema: Schema.Unknown },
            { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed([{ done: true }]), name: "annotation", outputSchema: Schema.Unknown },
          ],
        }),
    };

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker(),
      mockPipelineRunTracker({ completeUnitAndChain: () => Effect.succeed({ hasFailures: false, isRunComplete: true }) }),
      mockBQReader([]),
      mockTaskDispatcher(),
      mockLLM(),
      Layer.succeed(PipelineRegistry, PipelineRegistry.of(fakeRegistry)),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "video-1",
      passIndex: 1,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    await Effect.runPromise(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(cleanupHook).toHaveBeenCalledWith("cache-to-cleanup");
  });

  it("fails pipeline when context grounding resolve fails (hard gate)", async () => {
    const { layer: intermediatesLayer } = makePipelineIntermediatesTest();

    const fakeItems: RawItemRow[] = [
      fakeRawItemRow({ source_item_id: "video-1", title: "Unknown Players | Some Event" }),
    ];

    const fakeRegistry: Context.Tag.Service<typeof PipelineRegistry> = {
      resolve: () =>
        Effect.succeed({
          config: {
            description: "Test",
            inputQuery: () => ({ contentType: "vod_transcript", source: "youtube" }),
            name: "decision-trainer",
            passes: [
              { isFinal: true, name: "extraction", outputTable: "dt_extraction" },
            ],
          },
          contextGrounding: {
            cleanup: () => Effect.succeed(undefined),
            resolve: () => Effect.fail(new Error("Decklists not found for players")),
          },
          passes: [
            { execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed([]), name: "extraction", outputSchema: Schema.Unknown },
          ],
        }),
    };

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker(),
      mockPipelineRunTracker(),
      mockBQReader(fakeItems),
      mockTaskDispatcher(),
      mockLLM(),
      Layer.succeed(PipelineRegistry, PipelineRegistry.of(fakeRegistry)),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "video-1",
      passIndex: 0,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    const exit = await Effect.runPromiseExit(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(exit._tag).toBe("Failure");
  });

  it("fails unit when no input is available", async () => {
    const { layer: intermediatesLayer } = makePipelineIntermediatesTest();

    const failUnit = vi.fn(() => Effect.succeed({ hasFailures: true, isRunComplete: false }));

    const layers = Layer.mergeAll(
      mockContextResolver(),
      mockRunTracker(),
      mockPipelineRunTracker({ failUnit }),
      mockBQReader([]),
      mockTaskDispatcher(),
      mockLLM(),
      mockRegistryWithFakePass(),
      intermediatesLayer,
    );

    const payload: PipelineTaskPayload = {
      itemId: "nonexistent",
      passIndex: 0,
      pipeline: "decision-trainer",
      runId: "run-abc",
      type: "pipeline",
    };

    const result = await Effect.runPromise(
      workPipelineUnit(payload).pipe(Effect.provide(layers)),
    );

    expect(result.status).toBe("failed");
    expect(failUnit).toHaveBeenCalled();
  });
});
