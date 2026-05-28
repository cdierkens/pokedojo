/**
 * Watermark service — tracks transformer run state in Firestore.
 *
 * Collection: transformer_runs/{pipelineName}
 * Each document stores the last run's watermark (newest ingested_at processed),
 * allowing the next run to pick up only new items.
 */
import { Context, Effect, Layer } from "effect";

import type { TransformerRun } from "./types.js";

import { WatermarkError } from "./errors.js";

// ---------------------------------------------------------------------------
// Service interface
// ---------------------------------------------------------------------------

export interface WatermarkService {
  /** Get the last successful run for a pipeline (null if never run) */
  readonly getLastRun: (
    pipelineName: string,
  ) => Effect.Effect<null | TransformerRun, WatermarkError>;

  /** Save a run record (creates or overwrites) */
  readonly saveRun: (
    run: TransformerRun,
  ) => Effect.Effect<void, WatermarkError>;
}

export const WatermarkService = Context.GenericTag<WatermarkService>(
  "@pokedojo/WatermarkService",
);

// ---------------------------------------------------------------------------
// Firestore client dependency
// ---------------------------------------------------------------------------

export interface WatermarkFirestoreClient {
  readonly db: FirebaseFirestore.Firestore;
}

export const WatermarkFirestoreClient = Context.GenericTag<WatermarkFirestoreClient>(
  "@pokedojo/WatermarkFirestoreClient",
);

// ---------------------------------------------------------------------------
// Live implementation
// ---------------------------------------------------------------------------

const COLLECTION = "transformer_runs";

export const WatermarkServiceLive = Layer.effect(
  WatermarkService,
  Effect.map(WatermarkFirestoreClient, ({ db }) => ({
    getLastRun: (pipelineName: string) =>
      Effect.tryPromise({
        catch: (cause) =>
          new WatermarkError({ cause, message: `Failed to read watermark for ${pipelineName}`, pipeline: pipelineName }),
        try: async () => {
          const doc = await db.collection(COLLECTION).doc(pipelineName).get();
          if (!doc.exists) return null;
          const data = doc.data();
          if (!data) return null;
          const run: TransformerRun = {
            errors: Array.isArray(data.errors) ? data.errors : [],
            itemsProcessed: Number(data.itemsProcessed ?? 0),
            lastRunAt: String(data.lastRunAt ?? ""),
            lastWatermark: String(data.lastWatermark ?? ""),
            outputCount: Number(data.outputCount ?? 0),
            pipelineName: String(data.pipelineName ?? pipelineName),
            status: data.status === "failed" ? "failed" : "completed",
          };
          return run;
        },
      }),

    saveRun: (run: TransformerRun) =>
      Effect.tryPromise({
        catch: (cause) =>
          new WatermarkError({ cause, message: `Failed to save watermark for ${run.pipelineName}`, pipeline: run.pipelineName }),
        try: async () => {
          await db.collection(COLLECTION).doc(run.pipelineName).set({
            errors: [...run.errors],
            itemsProcessed: run.itemsProcessed,
            lastRunAt: run.lastRunAt,
            lastWatermark: run.lastWatermark,
            outputCount: run.outputCount,
            pipelineName: run.pipelineName,
            status: run.status,
          });
        },
      }),
  })),
);
