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
import { RunCompletion } from "./run-completion.js";
import { RunStore } from "./run-store.js";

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
  BatchLoader | RunCompletion | RunStore
> =>
  Effect.gen(function* () {
    const loader = yield* BatchLoader;
    const runCompletion = yield* RunCompletion;
    const runStore = yield* RunStore;

    const lastRun = yield* runStore.getLastRun(source.name).pipe(
      Effect.catchTags({
        FirestoreIndexMissingError: (e) => {
          if (e.indexUrl) {
            return Effect.logWarning(`Missing Firestore index. Create it: ${e.indexUrl}`).pipe(
              Effect.zipRight(Effect.succeed(null))
            );
          }
          return Effect.succeed(null);
        },
        FirestoreNotFoundError: () => Effect.succeed(null),
      })
    );

    const run = yield* runStore.startRun(source.name);

    const ctx: RunContext = {
      budget: {
        isExhausted: () => false,
        maxRequests: 1000,
        requestsUsed: 0,
      },
      lastRun,
    };

    const workUnits: WorkUnit[] = [];
    yield* Stream.runForEach(source.discover(ctx), (unit) =>
      Effect.sync(() => {
        workUnits.push(unit);
      })
    );

    const toProcess: WorkUnit[] = [];
    const limit = config.maxWorkUnits ?? Infinity;
    for (const unit of workUnits) {
      if (toProcess.length >= limit) break;
      if (source.shouldProcess) {
        const shouldDo = yield* source.shouldProcess(unit, ctx);
        if (shouldDo) toProcess.push(unit);
      } else {
        toProcess.push(unit);
      }
    }

    const allOutputs: OutputItem[] = [];
    const errors: string[] = [];
    let itemsProcessed = 0;
    let itemsFailed = 0;

    const mode = config.mode ?? "local";
    const delayMs = mode === "local" ? (config.requestDelayMs ?? 0) : 0;

    const processUnit = (unit: WorkUnit) =>
      Effect.gen(function* () {
        if (delayMs > 0) {
          yield* Effect.sleep(`${delayMs} millis`);
        }
        const input = yield* source.fetch(unit);
        const outputs = yield* source.transform(input, unit);
        return outputs;
      });

    const results = yield* Effect.forEach(
      toProcess,
      (unit) => Effect.either(processUnit(unit)),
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

    let loadResult: LoadResult = { errors: [], failed: 0, written: 0 };
    if (allOutputs.length > 0) {
      loadResult = yield* loader.loadItems(allOutputs);
      if (loadResult.errors.length > 0) {
        errors.push(...loadResult.errors);
      }
    }

    const stats: RunStats = {
      errors,
      itemsFailed: itemsFailed + loadResult.failed,
      itemsProcessed,
      rowsWritten: loadResult.written,
    };

    yield* runCompletion.completeRun(run.id, stats);

    return {
      errors,
      itemsFailed: stats.itemsFailed,
      itemsProcessed,
      runId: run.id,
      source: source.name,
    } satisfies IngestResult;
  });
