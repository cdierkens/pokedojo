/**
 * CLI script to run the decision-trainer pipeline end-to-end (single process).
 */
import {
  PipelineRunTracker,
  type PipelineTaskPayload,
  RunCompletion,
  RunStore,
  SourceMutex,
  UnitTracker,
} from "@pokedojo/ingest-framework";
import { Effect, Layer, Logger, LogLevel } from "effect";

import { BigQueryClientLive } from "../bigquery/client.js";
import { ContextResolverLive } from "../context/context-resolver.js";
import { DecklistFirestoreClientLive, DecklistSourceLive } from "../context/decklist-source-firestore.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { PipelineIntermediatesLive } from "../pipeline/intermediates.js";
import { dispatchPipeline, PipelineTaskDispatcher } from "../pipeline/pipeline-dispatcher.js";
import { PipelineRunTrackerLive } from "../pipeline/pipeline-tracker-live.js";
import { workPipelineUnit } from "../pipeline/pipeline-worker.js";
import { makePipelineRegistry, PipelineRegistry } from "../pipeline/registry.js";
import { GeminiService, GeminiServiceLive } from "../summarize/gemini.js";
import { TransformerBQReaderLive } from "../transform/bq-reader-live.js";
import { TransformerLLM } from "../transform/transformer-runner.js";

const args = process.argv.slice(2);
const itemFlag = args.indexOf("--item");
const singleItemId = itemFlag >= 0 ? args[itemFlag + 1] : undefined;
const sinceFlag = args.indexOf("--since");
const since = sinceFlag >= 0 ? args[sinceFlag + 1] : undefined;

const PIPELINE = "decision-trainer";
const collectedTasks: PipelineTaskPayload[] = [];

const CollectingDispatcher = Layer.succeed(PipelineTaskDispatcher, {
  enqueue: (payload) =>
    Effect.sync(() => {
      collectedTasks.push(payload);
    }),
});

const PipelineRunTrackerLayer = Layer.effect(
  PipelineRunTracker,
  Effect.map(FirestoreClient, (client) => PipelineRunTrackerLive(client)),
);

const RunServicesLayer = Layer.mergeAll(
  Layer.succeed(
    RunCompletion,
    RunCompletion.of({
      completeRun: () => Effect.succeed(undefined),
      markRunComplete: () => Effect.succeed(undefined),
    }),
  ),
  Layer.succeed(
    RunStore,
    RunStore.of({
      createCompletedRun: () => Effect.succeed({ completedAt: new Date(), errors: [], id: `run-${Date.now()}`, itemsFailed: 0, itemsProcessed: 0, source: PIPELINE, startedAt: new Date(), status: "completed" }),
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
      startRun: () => Effect.succeed({ completedAt: null, errors: [], id: `run-${Date.now()}`, itemsFailed: 0, itemsProcessed: 0, source: PIPELINE, startedAt: new Date(), status: "running" }),
      startRunWithParams: () => Effect.succeed({ completedAt: null, errors: [], id: `run-${Date.now()}`, itemsFailed: 0, itemsProcessed: 0, source: PIPELINE, startedAt: new Date(), status: "running" }),
    }),
  ),
  Layer.succeed(
    SourceMutex,
    SourceMutex.of({
      failRun: () => Effect.succeed(undefined),
      getActiveRun: () => Effect.succeed(null),
      startRunAtomic: () => Effect.succeed({ completedAt: null, errors: [], id: `run-${Date.now()}`, itemsFailed: 0, itemsProcessed: 0, source: PIPELINE, startedAt: new Date(), status: "running" }),
    }),
  ),
  Layer.succeed(
    UnitTracker,
    UnitTracker.of({
      claimUnit: () => Effect.succeed({ outcome: "claimed" }),
      createUnits: () => Effect.succeed(undefined),
      getUnitStatus: () => Effect.succeed("pending"),
      markEnqueueFailures: () => Effect.succeed(undefined),
      transitionUnit: () => Effect.succeed({ isComplete: false }),
    }),
  ),
);

const PipelineRegistryLive = Layer.succeed(PipelineRegistry, makePipelineRegistry());

const TransformerLLMLive = Layer.effect(
  TransformerLLM,
  Effect.map(GeminiService, (svc) => ({ service: svc })),
);

const Layers = Layer.mergeAll(
  PipelineRunTrackerLayer,
  RunServicesLayer,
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

const program = Effect.gen(function* () {
  yield* Effect.logInfo(`🚀 Running pipeline "${PIPELINE}"${singleItemId ? ` for item ${singleItemId}` : ""}`);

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

  let round = 0;
  while (collectedTasks.length > 0) {
    round++;
    const batch = collectedTasks.splice(0, collectedTasks.length);
    yield* Effect.logInfo(`
⚙️  Round ${round}: processing ${batch.length} tasks (pass ${batch[0]?.passIndex})`);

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

  yield* Effect.logInfo(`
✅ Pipeline complete after ${round} rounds`);
});

Effect.runPromise(
  program.pipe(
    Effect.provide(Layers),
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Debug),
    Effect.tapErrorCause((cause) =>
      Effect.sync(() => {
        process.stderr.write(`
❌ Pipeline failed:
${cause}
`);
      }),
    ),
  ),
).then(
  () => process.exit(0),
  (err) => {
    process.stderr.write(`
❌ Unhandled: ${String(err)}
`);
    process.exit(1);
  },
);
