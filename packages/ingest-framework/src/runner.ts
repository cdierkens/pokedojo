import { Effect, Stream } from "effect";

import type {
  IngestRunnerConfig,
  IngestSource,
  OutputItem,
  RunContext,
  RunStats,
  WorkUnit,
} from "./types.js";

import { BatchLoader, type LoadResult } from "./batch-loader.js";
import {
  type DiscoverError,
  type FetchError,
  type FirestoreIndexMissingError,
  type FirestoreNotFoundError,
  type FirestorePermissionError,
  LoadError,
  type RunTrackerError,
  type TransformError,
} from "./errors.js";
import { RunTracker } from "./run-tracker.js";

/** Result of a full ingest run */
export interface IngestResult {
  readonly errors: readonly string[];
  readonly itemsFailed: number;
  readonly itemsProcessed: number;
  readonly runId: string;
  readonly source: string;
}

type RunError =
  | DiscoverError
  | FetchError
  | FirestoreIndexMissingError
  | FirestoreNotFoundError
  | FirestorePermissionError
  | LoadError
  | RunTrackerError
  | TransformError;

/**
 * Run a full ingest pipeline for a given source.
 */
export const runIngest = <TConfig, TInput>(
  source: IngestSource<TConfig, TInput>,
  config: IngestRunnerConfig = { concurrency: 5, maxErrors: 50 }
): Effect.Effect<
  IngestResult,
  RunError,
  BatchLoader | RunTracker
> =>
  Effect.gen(function* () {
    const tracker = yield* RunTracker;
    const loader = yield* BatchLoader;

    // 1. Get last run for cursor resumption (null on first run)
    const lastRun = yield* tracker.getLastRun(source.name).pipe(
      Effect.catchTags({
        FirestoreIndexMissingError: (e) => {
          // Log the index URL so the developer can create it
          if (e.indexUrl) {
            Effect.logWarning(`Missing Firestore index. Create it: ${e.indexUrl}`);
          }
          return Effect.succeed(null);
        },
        FirestoreNotFoundError: () => Effect.succeed(null),
      })
    );

    // 2. Start a new run
    const run = yield* tracker.startRun(source.name);

    const ctx: RunContext = {
      budget: {
        isExhausted: () => false,
        maxRequests: 1000,
        requestsUsed: 0,
      },
      lastRun,
    };

    // 3. Discover work units
    const workUnits: WorkUnit[] = [];
    yield* Stream.runForEach(source.discover(ctx), (unit) =>
      Effect.sync(() => {
        workUnits.push(unit);
      })
    );

    // 4. Filter (shouldProcess)
    const toProcess: WorkUnit[] = [];
    for (const unit of workUnits) {
      if (source.shouldProcess) {
        const shouldDo = yield* source.shouldProcess(unit, ctx);
        if (shouldDo) toProcess.push(unit);
      } else {
        toProcess.push(unit);
      }
    }

    // 5. Fetch + Transform + Collect outputs (concurrency-limited)
    const allOutputs: OutputItem[] = [];
    const errors: string[] = [];
    let itemsProcessed = 0;
    let itemsFailed = 0;

    const mode = config.mode ?? "local";
    const delayMs = mode === "local" ? (config.requestDelayMs ?? 0) : 0;

    const processUnit = (unit: WorkUnit) =>
      Effect.gen(function* () {
        // Rate limit: pause before each fetch (local mode only)
        if (delayMs > 0) {
          yield* Effect.sleep(`${delayMs} millis`);
        }
        const input = yield* Effect.catchAll(source.fetch(unit), (err) =>
          Effect.fail(err)
        );
        const outputs = yield* Effect.catchAll(
          source.transform(input, unit),
          (err) => Effect.fail(err)
        );
        return outputs;
      });

    // Process with concurrency limit, collecting results
    const results = yield* Effect.forEach(
      toProcess,
      (unit) =>
        Effect.either(processUnit(unit)),
      { concurrency: config.concurrency }
    );

    for (const result of results) {
      if (result._tag === "Right") {
        allOutputs.push(...result.right);
        itemsProcessed++;
      } else {
        itemsFailed++;
        const err = result.left;
        errors.push(`${err._tag}: ${err.message}`);
        if (errors.length >= config.maxErrors) break;
      }
    }

    // 6. Load all outputs in batch
    let loadResult: LoadResult = { errors: [], failed: 0, written: 0 };
    if (allOutputs.length > 0) {
      loadResult = yield* loader.loadItems(allOutputs);
      if (loadResult.errors.length > 0) {
        errors.push(...loadResult.errors);
      }
    }

    // 7. Complete the run
    const stats: RunStats = {
      errors,
      itemsFailed: itemsFailed + loadResult.failed,
      itemsProcessed,
    };

    if (itemsFailed > 0 || loadResult.failed > 0) {
      yield* tracker.completeRun(run.id, stats);
    } else {
      yield* tracker.completeRun(run.id, stats);
    }

    return {
      errors,
      itemsFailed: stats.itemsFailed,
      itemsProcessed,
      runId: run.id,
      source: source.name,
    } satisfies IngestResult;
  });
