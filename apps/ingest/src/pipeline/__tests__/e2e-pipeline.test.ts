import {
  type IngestFirestoreClient,
  makePipelineUnitId,
  PipelineRunTracker,
  type PipelineTaskPayload,
  RunCompletion,
  RunStore,
  SourceMutex,
  UnitTracker,
} from "@pokedojo/ingest-framework";
import { Effect, Layer, Schema } from "effect";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { PassContext } from "../../transform/types.js";

import { geminiCacheStubs } from "../../test-helpers/gemini-stubs.js";
import { TransformerBQReader, TransformerLLM } from "../../transform/transformer-runner.js";
import { makePipelineIntermediatesTest } from "../intermediates.js";
import { PipelineTaskDispatcher } from "../pipeline-dispatcher.js";
import { dispatchPipeline } from "../pipeline-dispatcher.js";
import { PipelineRunTrackerLive } from "../pipeline-tracker-live.js";
import { workPipelineUnit } from "../pipeline-worker.js";
import { PipelineRegistry } from "../registry.js";
import { fakeIngestRun, fakeRawItemRow } from "./_helpers.js";

// ---------------------------------------------------------------------------
// In-memory Firestore fake (same as pipeline-tracker-live test)
// ---------------------------------------------------------------------------

interface FakeDoc {
  data: Record<string, unknown>;
  id: string;
}

function makeFakeFirestore() {
  const docs = new Map<string, FakeDoc>();

  const makeDocRef = (path: string): Record<string, unknown> => ({
    collection: (sub: string) => makeCollectionRef(`${path}/${sub}`),
    get: async () => {
      const doc = docs.get(path);
      return {
        data: () => doc?.data ?? {},
        exists: doc != null,
        id: path.split("/").pop() ?? "",
      };
    },
    id: path.split("/").pop() ?? "",
    path,
  });

  const makeCollectionRef = (basePath: string) => ({
    doc: (id: string) => makeDocRef(`${basePath}/${id}`),
    get: async () => {
      const results: { data: () => Record<string, unknown>; id: string }[] = [];
      for (const [key, val] of docs) {
        if (key.startsWith(basePath + "/") && key.split("/").length === basePath.split("/").length + 1) {
          results.push({ data: () => val.data, id: val.id });
        }
      }
      return { docs: results, empty: results.length === 0 };
    },
    where: (_field: string, _op: string, _value: unknown) => ({
      get: async () => {
        const results: { data: () => Record<string, unknown>; id: string }[] = [];
        for (const [key, val] of docs) {
          if (key.startsWith(basePath + "/") && key.split("/").length === basePath.split("/").length + 1) {
            const fieldVal = val.data[_field];
            if (_op === "==" && fieldVal === _value) {
              results.push({ data: () => val.data, id: val.id });
            }
          }
        }
        return { docs: results, empty: results.length === 0 };
      },
      where: () => ({
        get: async () => ({ docs: [], empty: true }),
      }),
    }),
  });

  const client: IngestFirestoreClient = {
    db: {
      batch: () => {
        const ops: (() => void)[] = [];
        return {
          commit: async () => { ops.forEach((op) => op()); },
          set: (ref: { path: string }, data: Record<string, unknown>) => {
            ops.push(() => docs.set(ref.path, { data, id: ref.path.split("/").pop() ?? "" }));
          },
          update: (ref: { path: string }, data: Record<string, unknown>) => {
            ops.push(() => {
              const existing = docs.get(ref.path);
              if (existing) {
                docs.set(ref.path, { data: { ...existing.data, ...data }, id: existing.id });
              }
            });
          },
        };
      },
      collection: (path: string) => makeCollectionRef(path),
      runTransaction: async (fn) => {
        const tx = {
          get: async (ref: { path: string }) => {
            const doc = docs.get(ref.path);
            return {
              data: () => doc?.data ?? {},
              exists: doc != null,
              id: ref.path.split("/").pop() ?? "",
            };
          },
          set: (ref: { path: string }, data: Record<string, unknown>) => {
            docs.set(ref.path, { data, id: ref.path.split("/").pop() ?? "" });
          },
          update: (ref: { path: string }, data: Record<string, unknown>) => {
            const existing = docs.get(ref.path);
            if (existing) {
              docs.set(ref.path, { data: { ...existing.data, ...data }, id: existing.id });
            }
          },
        };
        return fn(tx);
      },
    },
  };

  return { client, docs };
}

// ---------------------------------------------------------------------------
// E2E Integration Test
// ---------------------------------------------------------------------------

describe("Pipeline E2E: dispatch → work all passes → run complete", () => {
  it("processes 2 items through 2 passes to completion", async () => {
    const { client, docs } = makeFakeFirestore();
    const { layer: intermediatesLayer, store } = makePipelineIntermediatesTest();
    const enqueued: PipelineTaskPayload[] = [];

    // Real PipelineRunTracker (Firestore-backed with in-memory fake)
    const pipelineRunTrackerLayer = Layer.succeed(
      PipelineRunTracker,
      PipelineRunTrackerLive(client),
    );

    const runCompletionLayer = Layer.succeed(
      RunCompletion,
      RunCompletion.of({
        completeRun: () => Effect.succeed(undefined),
        markRunComplete: () => Effect.succeed(undefined),
      }),
    );

    const runStoreLayer = Layer.succeed(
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
      }),
    );

    const sourceMutexLayer = Layer.succeed(
      SourceMutex,
      SourceMutex.of({
        failRun: () => Effect.succeed(undefined),
        getActiveRun: () => Effect.succeed(null),
        startRunAtomic: () => Effect.succeed(fakeIngestRun()),
      }),
    );

    const unitTrackerLayer = Layer.succeed(
      UnitTracker,
      UnitTracker.of({
        claimUnit: () => Effect.succeed({ outcome: "claimed" }),
        createUnits: () => Effect.succeed(undefined),
        getUnitStatus: () => Effect.succeed("pending"),
        markEnqueueFailures: () => Effect.succeed(undefined),
        transitionUnit: () => Effect.succeed({ isComplete: false }),
      }),
    );

    // BQ reader returns 2 items
    const fakeItems: RawItemRow[] = [
      fakeRawItemRow({ source_item_id: "video-1" }),
      fakeRawItemRow({ source_item_id: "video-2" }),
    ];
    const bqReaderLayer = Layer.succeed(
      TransformerBQReader,
      TransformerBQReader.of({
        queryForPipeline: () => Effect.succeed(fakeItems),
      }),
    );

    // Task dispatcher collects enqueued payloads
    const dispatcherLayer = Layer.succeed(
      PipelineTaskDispatcher,
      PipelineTaskDispatcher.of({
        enqueue: (payload) => Effect.sync(() => { enqueued.push(payload); }),
      }),
    );

    // LLM mock
    const llmLayer = Layer.succeed(
      TransformerLLM,
      TransformerLLM.of({
        service: {
          ...geminiCacheStubs,
          generateContent: () => Effect.succeed("mocked"),
          generateJson: () => Effect.succeed({}),
        },
      }),
    );

    // Registry with 2-pass pipeline
    const registryLayer = Layer.succeed(
      PipelineRegistry,
      PipelineRegistry.of({
        resolve: () =>
          Effect.succeed({
            config: {
              description: "E2E test pipeline",
              inputQuery: () => ({ contentType: "vod_transcript", source: "youtube" }),
              name: "decision-trainer",
              passes: [
                { isFinal: false, name: "extraction", outputTable: "dt_extraction" },
                { isFinal: true, name: "annotation", outputTable: "dt_annotation" },
              ],
            },
            passes: [
              {
                execute: (input: readonly unknown[], _ctx: PassContext) =>
                  Effect.succeed(input.map(() => ({ extracted: true }))),
                name: "extraction",
                outputSchema: Schema.Unknown,
              },
              {
                execute: (input: readonly unknown[], _ctx: PassContext) =>
                  Effect.succeed(input.map(() => ({ scenario: "final-output" }))),
                name: "annotation",
                outputSchema: Schema.Unknown,
              },
            ],
          }),
      }),
    );

    const allLayers = Layer.mergeAll(
      pipelineRunTrackerLayer,
      runCompletionLayer,
      runStoreLayer,
      sourceMutexLayer,
      unitTrackerLayer,
      bqReaderLayer,
      dispatcherLayer,
      llmLayer,
      registryLayer,
      intermediatesLayer,
    );

    // --- STEP 1: Dispatch ---
    const dispatchResult = await Effect.runPromise(
      dispatchPipeline("decision-trainer", {}).pipe(Effect.provide(allLayers)),
    );

    expect(dispatchResult.dispatched).toBe(2);
    expect(dispatchResult.failed).toBe(0);
    expect(enqueued).toHaveLength(2);
    expect(enqueued[0].passIndex).toBe(0);

    // Run doc should exist
    const runDoc = docs.get(`ingest_runs/${dispatchResult.runId}`);
    expect(runDoc?.data.status).toBe("running");
    expect(runDoc?.data.unitsCreated).toBe(2);

    // --- STEP 2: Work pass-0 for both items ---
    enqueued.length = 0;

    for (const itemId of ["video-1", "video-2"]) {
      const result = await Effect.runPromise(
        workPipelineUnit({
          itemId,
          passIndex: 0,
          pipeline: "decision-trainer",
          runId: dispatchResult.runId,
          type: "pipeline",
        }).pipe(Effect.provide(allLayers)),
      );

      expect(result.status).toBe("succeeded");
      expect(result.passName).toBe("extraction");
      expect(result.childUnitId).toBe(
        makePipelineUnitId(dispatchResult.runId, 1, itemId),
      );
    }

    // Intermediates should have extraction output
    expect(store.get(`${dispatchResult.runId}/extraction/video-1`)).toEqual([{ extracted: true }]);
    expect(store.get(`${dispatchResult.runId}/extraction/video-2`)).toEqual([{ extracted: true }]);

    // Next-pass tasks should be enqueued
    expect(enqueued).toHaveLength(2);
    expect(enqueued[0].passIndex).toBe(1);

    // --- STEP 3: Work pass-1 (final) for both items ---
    enqueued.length = 0;

    const results = [];
    for (const itemId of ["video-1", "video-2"]) {
      const result = await Effect.runPromise(
        workPipelineUnit({
          itemId,
          passIndex: 1,
          pipeline: "decision-trainer",
          runId: dispatchResult.runId,
          type: "pipeline",
        }).pipe(Effect.provide(allLayers)),
      );
      results.push(result);
    }

    // Both should succeed with no child
    expect(results[0].status).toBe("succeeded");
    expect(results[0].childUnitId).toBeNull();
    expect(results[1].status).toBe("succeeded");

    // Last unit should mark run complete
    expect(results[1].isRunComplete).toBe(true);

    // No further tasks enqueued (final pass)
    expect(enqueued).toHaveLength(0);

    // Annotation intermediates should exist
    expect(store.get(`${dispatchResult.runId}/annotation/video-1`)).toEqual([{ scenario: "final-output" }]);

    // Run doc should be completed
    const finalRunDoc = docs.get(`ingest_runs/${dispatchResult.runId}`);
    expect(finalRunDoc?.data.status).toBe("completed");
    expect(finalRunDoc?.data.completedAt).toBeDefined();
  });
});
