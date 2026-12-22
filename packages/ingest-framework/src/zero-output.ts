import { classifySourceOutput, RECENT_RUNS_LIMIT } from "@pokedojo/logic";
import { getSourceHealthConfig } from "@pokedojo/types";
import { Effect } from "effect";

import {
  classifyFirestoreError,
  docToIngestRun,
  INGEST_RUNS_COLLECTION,
  type IngestFirestoreClient,
} from "./run-tracker-shared.js";

/**
 * Emit the alertable warning when a source run has sustained zero output.
 * Centralized here so every run-completion path gets the same behavior.
 */
export const reportZeroOutputForSource = (
  client: IngestFirestoreClient,
  source: string,
  now: Date = new Date(),
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const recentRuns = yield* Effect.either(
      Effect.tryPromise({
        catch: (cause) => classifyFirestoreError(cause, `getRecentRuns(${source})`),
        try: async () => {
          const snapshot = await client.db
            .collection(INGEST_RUNS_COLLECTION)
            .where("source", "==", source)
            .orderBy("startedAt", "desc")
            .limit(RECENT_RUNS_LIMIT)
            .get();
          return snapshot.docs.map(docToIngestRun);
        },
      }),
    );

    if (recentRuns._tag === "Left") {
      yield* Effect.logWarning("Zero-output check skipped").pipe(
        Effect.annotateLogs({
          error: String(recentRuns.left),
          source,
        }),
      );
      return;
    }

    const config = getSourceHealthConfig(source);
    const output = classifySourceOutput({
      cadence: config.cadence,
      now,
      outputCadence: config.outputCadence,
      outputPolicy: config.outputPolicy,
      recentRuns: recentRuns.right,
    });
    if (output.state !== "zero-output") return;

    yield* Effect.logWarning("Source completed with zero output").pipe(
      Effect.annotateLogs({
        consecutiveZeroRuns: output.consecutiveZeroRuns,
        lastOutputAt: output.lastOutputAt ?? "never",
        source,
      }),
    );
  });
