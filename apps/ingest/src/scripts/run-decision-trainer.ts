/**
 * CLI script to run the decision-trainer pipeline end-to-end (single process).
 *
 * Usage:
 *   npx tsx src/scripts/run-decision-trainer.ts [--item <videoId>] [--since <ISO>]
 *
 * Dispatches the pipeline, collects enqueued tasks, and processes them inline.
 */
import {
  PipelineRunTracker,
  type PipelineTaskPayload,
  RunTracker,
} from "@pokedojo/ingest-framework";
import { Effect, Layer, Logger, LogLevel } from "effect";

import { BigQueryClientLive } from "../bigquery/client.js";
import { ContextResolverLive } from "../context/context-resolver.js";
import { DecklistFirestoreClientLive, DecklistSourceLive } from "../context/decklist-source-firestore.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { PipelineIntermediatesLive } from "../pipeline/intermediates.js";
import { PipelineTaskDispatcher } from "../pipeline/pipeline-dispatcher.js";
import { dispatchPipeline } from "../pipeline/pipeline-dispatcher.js";
import { PipelineRunTrackerLive } from "../pipeline/pipeline-tracker-live.js";
import { workPipelineUnit } from "../pipeline/pipeline-worker.js";
import { makePipelineRegistry, PipelineRegistry } from "../pipeline/registry.js";
import { GeminiService, GeminiServiceLive } from "../summarize/gemini.js";
import { TransformerBQReaderLive } from "../transform/bq-reader-live.js";
import { TransformerLLM } from "../transform/transformer-runner.js";

// --- Parse CLI args ---
const args = process.argv.slice(2);
const itemFlag = args.indexOf("--item");
const singleItemId = itemFlag >= 0 ? args[itemFlag + 1] : undefined;
const sinceFlag = args.indexOf("--since");
const since = sinceFlag >= 0 ? args[sinceFlag + 1] : undefined;

const PIPELINE = "decision-trainer";

// --- Collect-and-process dispatcher ---
const collectedTasks: PipelineTaskPayload[] = [];

const CollectingDispatcher = Layer.succeed(PipelineTaskDispatcher, {
  enqueue: (payload) =>
    Effect.sync(() => {
      collectedTasks.push(payload);
    }),
});

// --- Build layers ---
const PipelineRunTrackerLayer = Layer.effect(
  PipelineRunTracker,
  Effect.map(FirestoreClient, (client) => PipelineRunTrackerLive(client)),
);

const RunTrackerLayer = Layer.succeed(
  RunTracker,
  RunTracker.of({
    claimUnit: () => Effect.succeed({ outcome: "claimed" }),
    completeRun: () => Effect.succeed(undefined),
    createCompletedRun: () => Effect.succeed({ completedAt: new Date(), errors: [], id: `run-${Date.now()}`, itemsFailed: 0, itemsProcessed: 0, source: PIPELINE, startedAt: new Date(), status: "completed" }),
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
    startRun: () => Effect.succeed({ completedAt: null, errors: [], id: `run-${Date.now()}`, itemsFailed: 0, itemsProcessed: 0, source: PIPELINE, startedAt: new Date(), status: "running" }),
    startRunAtomic: () => Effect.succeed({ completedAt: null, errors: [], id: `run-${Date.now()}`, itemsFailed: 0, itemsProcessed: 0, source: PIPELINE, startedAt: new Date(), status: "running" }),
    startRunWithParams: () => Effect.succeed({ completedAt: null, errors: [], id: `run-${Date.now()}`, itemsFailed: 0, itemsProcessed: 0, source: PIPELINE, startedAt: new Date(), status: "running" }),
    transitionUnit: () => Effect.succeed({ isComplete: false }),
  }),
);

const PipelineRegistryLive = Layer.succeed(PipelineRegistry, makePipelineRegistry());

const TransformerLLMLive = Layer.effect(
  TransformerLLM,
  Effect.map(GeminiService, (svc) => ({ service: svc })),
);

const Layers = Layer.mergeAll(
  PipelineRunTrackerLayer,
  RunTrackerLayer,
  PipelineRegistryLive,
  CollectingDispatcher,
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

// --- Main ---
const program = Effect.gen(function* () {
  yield* Effect.logInfo(`🚀 Running pipeline "${PIPELINE}"${singleItemId ? ` for item ${singleItemId}` : ""}`);

  // 1. Dispatch — reads items from BQ and creates work units
  const dispatchResult = yield* dispatchPipeline(PIPELINE, {
    ...(since ? { since } : {}),
    ...(singleItemId ? { limit: 200 } : { limit: 1 }),
  });

  yield* Effect.logInfo(
    `📦 Dispatch complete: ${dispatchResult.dispatched} items, ${dispatchResult.failed} failed`,
  );

  if (dispatchResult.dispatched === 0) {
    yield* Effect.logWarning("No items to process. Exiting.");
    return;
  }

  // 2. Filter to the requested item if specified
  if (singleItemId) {
    const before = collectedTasks.length;
    const filtered = collectedTasks.filter((t) => t.itemId === singleItemId);
    collectedTasks.splice(0, collectedTasks.length, ...filtered);
    if (collectedTasks.length === 0) {
      yield* Effect.logWarning(
        `Item ${singleItemId} not found in BQ results (had ${before} items). Try without --item to see what's available.`,
      );
      return;
    }
  }

  // 3. Process collected tasks sequentially
  let round = 0;
  while (collectedTasks.length > 0) {
    round++;
    const batch = collectedTasks.splice(0, collectedTasks.length);
    yield* Effect.logInfo(`\n⚙️  Round ${round}: processing ${batch.length} tasks (pass ${batch[0]?.passIndex})`);

    for (const task of batch) {
      yield* Effect.logInfo(`  → Working: ${task.itemId} pass=${task.passIndex}`);
      const result = yield* Effect.catchAll(
        workPipelineUnit(task),
        (err) =>
          Effect.gen(function* () {
            yield* Effect.logError(`  ❌ Error: ${String(err)}`);
            return { error: String(err), outcome: "error" as const };
          }),
      );
      yield* Effect.logInfo(`  ✓ Result: ${JSON.stringify(result).slice(0, 300)}`);
    }
  }

  yield* Effect.logInfo(`\n✅ Pipeline complete after ${round} rounds`);
});

// --- Run ---
Effect.runPromise(
  program.pipe(
    Effect.provide(Layers),
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Debug),
    Effect.tapErrorCause((cause) =>
      Effect.sync(() => {
        process.stderr.write(`\n❌ Pipeline failed:\n${cause}\n`);
      }),
    ),
  ),
).then(
  () => process.exit(0),
  (err) => {
    process.stderr.write(`\n❌ Unhandled: ${String(err)}\n`);
    process.exit(1);
  },
);
