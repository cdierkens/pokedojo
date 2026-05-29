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

import { BigQueryClientLive } from "../bigquery/client.js";
import { ContextResolverLive } from "../context/context-resolver.js";
import { DecklistFirestoreClientLive, DecklistSourceLive } from "../context/decklist-source-firestore.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { GeminiService, GeminiServiceLive } from "../summarize/gemini.js";
import { TransformerBQReaderLive } from "../transform/bq-reader-live.js";
import { TransformerLLM } from "../transform/transformer-runner.js";
import { PipelineIntermediatesLive } from "./intermediates.js";
import { PipelineEnqueueError, PipelineTaskDispatcher } from "./pipeline-dispatcher.js";
import { PipelineRunTrackerLive } from "./pipeline-tracker-live.js";
import { makePipelineRegistry, PipelineRegistry } from "./registry.js";

// --- PipelineRunTracker (Firestore-backed) ---

const PipelineRunTrackerLayer = Layer.effect(
  PipelineRunTracker,
  Effect.map(FirestoreClient, (client) => PipelineRunTrackerLive(client)),
);

// --- PipelineRegistry ---

const PipelineRegistryLive = Layer.succeed(PipelineRegistry, makePipelineRegistry());

// --- PipelineTaskDispatcher (calls /work locally, Cloud Tasks in prod) ---

const PipelineTaskDispatcherLocal = Layer.succeed(PipelineTaskDispatcher, {
  enqueue: (payload) =>
    Effect.gen(function* () {
      const port = process.env.PORT ?? "8080";
      const url = `http://localhost:${port}/work`;

      yield* Effect.logInfo(
        `[pipeline-task-dispatcher] enqueuing locally: ${payload.pipeline} pass=${payload.passIndex} item=${payload.itemId}`,
      );

      yield* Effect.tryPromise({
        catch: (cause) => {
          const msg = cause instanceof Error ? cause.message : String(cause);
          return new PipelineEnqueueError({ message: `Local pipeline work call failed: ${msg}`, payload });
        },
        try: async () => {
          const res = await fetch(url, {
            body: JSON.stringify({ ...payload, type: "pipeline" }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          });
          if (!res.ok) {
            const body = await res.text();
            return Promise.reject(new Error(`HTTP ${res.status}: ${body}`));
          }
        },
      });
    }),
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
  PipelineRunTrackerLayer,
  PipelineRegistryLive,
  PipelineTaskDispatcherLocal,
  PipelineIntermediatesLive,
  TransformerBQReaderLive,
  TransformerLLMLive,
  ContextResolverLive.pipe(
    Layer.provide(DecklistSourceLive),
    Layer.provide(DecklistFirestoreClientLive),
  ),
  DecklistFirestoreClientLive,
).pipe(
  Layer.provide(FirestoreClientLive),
  Layer.provide(BigQueryClientLive),
  Layer.provide(GeminiServiceLive),
);
