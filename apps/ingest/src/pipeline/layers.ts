/**
 * Pipeline layer composition.
 *
 * Provides all dependencies needed by pipeline dispatch/work handlers:
 * - PipelineRunTracker (stub until Task 8 implements Live)
 * - PipelineRegistry
 * - PipelineTaskDispatcher (bridges to existing Dispatcher service)
 * - PipelineIntermediates (Firestore-backed)
 * - TransformerBQReader (reuse from transform/)
 * - TransformerLLM (wraps GeminiService)
 */
import {
  PipelineRunTracker,
} from "@pokedojo/ingest-framework";
import { Effect, Layer } from "effect";

import { FirestoreClientLive } from "../firestore-client.js";
import { GeminiService, GeminiServiceLive } from "../summarize/gemini.js";
import { TransformerBQReaderLive } from "../transform/bq-reader-live.js";
import { TransformerLLM } from "../transform/transformer-runner.js";
import { BigQueryClientLive } from "../bigquery/client.js";
import { PipelineIntermediatesLive } from "./intermediates.js";
import { PipelineTaskDispatcher } from "./pipeline-dispatcher.js";
import { makePipelineRegistry, PipelineRegistry } from "./registry.js";

// --- PipelineRunTracker stub (Task 8 will replace with Live) ---

const PipelineRunTrackerStub = Layer.succeed(PipelineRunTracker, {
  completeUnitAndChain: () =>
    Effect.succeed({ hasFailures: false, isRunComplete: false }),
  createPipelineRun: () => Effect.void,
  failUnit: () => Effect.succeed({ hasFailures: true, isRunComplete: false }),
  findOrphanedUnits: () => Effect.succeed([]),
});

// --- PipelineRegistry ---

const PipelineRegistryLive = Layer.succeed(PipelineRegistry, makePipelineRegistry());

// --- PipelineTaskDispatcher (TODO: bridge to Cloud Tasks in prod) ---

const PipelineTaskDispatcherStub = Layer.succeed(PipelineTaskDispatcher, {
  enqueue: (payload) =>
    Effect.logInfo(`[pipeline-task-dispatcher] would enqueue: ${JSON.stringify(payload)}`).pipe(
      Effect.as(undefined),
    ),
});

// --- PipelineIntermediates (already wired to pull FirestoreClient) ---
// Uses PipelineIntermediatesLive directly from intermediates.ts

// --- TransformerLLM (wraps GeminiService) ---

const TransformerLLMLive = Layer.effect(
  TransformerLLM,
  Effect.map(GeminiService, (service) => ({ service })),
);

// --- Composed pipeline layer ---

/**
 * All layers needed by pipeline dispatch and work handlers.
 * Provide this to any Effect that calls dispatchPipeline / workPipelineUnit.
 */
export const PipelineLayers = Layer.mergeAll(
  PipelineRunTrackerStub,
  PipelineRegistryLive,
  PipelineTaskDispatcherStub,
  PipelineIntermediatesLive,
  TransformerBQReaderLive,
  TransformerLLMLive,
).pipe(
  Layer.provide(FirestoreClientLive),
  Layer.provide(BigQueryClientLive),
  Layer.provide(GeminiServiceLive),
);
