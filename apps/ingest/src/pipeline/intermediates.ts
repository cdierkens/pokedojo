import {
  PipelineIntermediateReadError,
  PipelineOutputWriteError,
} from "@pokedojo/ingest-framework";
/**
 * PipelineIntermediates — Firestore-backed storage for pass handoff data.
 *
 * Path: pipeline_intermediates/{runId}/{passName}/{itemId}
 *
 * Used between passes in a distributed pipeline:
 * - Worker writes output after pass N succeeds
 * - Worker reads input before pass N+1 executes
 */
import { Context, Effect, Layer } from "effect";

import { FirestoreClient } from "../firestore-client.js";

// ---------------------------------------------------------------------------
// Service Interface
// ---------------------------------------------------------------------------

export interface PipelineIntermediates {
  /** Read intermediate output from a previous pass (fails if missing). */
  readonly read: (args: {
    readonly itemId: string;
    readonly passName: string;
    readonly runId: string;
  }) => Effect.Effect<unknown, PipelineIntermediateReadError>;

  /**
   * Read intermediate output, returning `null` when missing.
   * Only fails on infrastructure errors — a missing intermediate is not an error.
   */
  readonly readOptional: (args: {
    readonly itemId: string;
    readonly passName: string;
    readonly runId: string;
  }) => Effect.Effect<null | unknown, PipelineIntermediateReadError>;

  /** Write intermediate output after a pass succeeds */
  readonly write: (args: {
    readonly itemId: string;
    readonly output: unknown;
    readonly passName: string;
    readonly runId: string;
  }) => Effect.Effect<void, PipelineOutputWriteError>;
}

export const PipelineIntermediates =
  Context.GenericTag<PipelineIntermediates>("@pokedojo/PipelineIntermediates");

// ---------------------------------------------------------------------------
// Live Implementation (Firestore)
// ---------------------------------------------------------------------------

const COLLECTION = "pipeline_intermediates";

export const PipelineIntermediatesLive = Layer.effect(
  PipelineIntermediates,
  Effect.gen(function* () {
    const { db } = yield* FirestoreClient;

    return PipelineIntermediates.of({
      read: ({ itemId, passName, runId }) =>
        Effect.gen(function* () {
          const docRef = db
            .collection(COLLECTION)
            .doc(runId)
            .collection(passName)
            .doc(itemId);

          const snap = yield* Effect.tryPromise({
            catch: (cause) =>
              new PipelineIntermediateReadError({
                itemId,
                message: `Failed to read intermediate: ${cause instanceof Error ? cause.message : String(cause)}`,
                passName,
              }),
            try: () => docRef.get(),
          });

          if (!snap.exists) {
            return yield* Effect.fail(
              new PipelineIntermediateReadError({
                itemId,
                message: `No intermediate found for ${passName}/${itemId} in run ${runId}`,
                passName,
              }),
            );
          }

          const data = snap.data();
          return data?.output;
        }),

      readOptional: ({ itemId, passName, runId }) =>
        Effect.gen(function* () {
          const snap = yield* Effect.tryPromise({
            catch: (cause) =>
              new PipelineIntermediateReadError({
                itemId,
                message: `Failed to read intermediate: ${cause instanceof Error ? cause.message : String(cause)}`,
                passName,
              }),
            try: () =>
              db
                .collection(COLLECTION)
                .doc(runId)
                .collection(passName)
                .doc(itemId)
                .get(),
          });

          if (!snap.exists) return null;
          const data = snap.data();
          return data?.output ?? null;
        }),

      write: ({ itemId, output, passName, runId }) =>
        Effect.tryPromise({
          catch: (cause) =>
            new PipelineOutputWriteError({
              cause,
              itemId,
              message: `Failed to write intermediate: ${cause instanceof Error ? cause.message : String(cause)}`,
              passName,
            }),
          try: () =>
            db
              .collection(COLLECTION)
              .doc(runId)
              .collection(passName)
              .doc(itemId)
              .set({ output, updatedAt: new Date().toISOString() }),
        }),
    });
  }),
);

// ---------------------------------------------------------------------------
// Test Implementation (in-memory)
// ---------------------------------------------------------------------------

export const makePipelineIntermediatesTest = (): {
  readonly layer: Layer.Layer<PipelineIntermediates>;
  readonly store: Map<string, unknown>;
} => {
  const store = new Map<string, unknown>();
  const key = (runId: string, passName: string, itemId: string) =>
    `${runId}/${passName}/${itemId}`;

  const layer = Layer.succeed(
    PipelineIntermediates,
    PipelineIntermediates.of({
      read: ({ itemId, passName, runId }) =>
        Effect.gen(function* () {
          const k = key(runId, passName, itemId);
          const value = store.get(k);
          if (value === undefined) {
            return yield* Effect.fail(
              new PipelineIntermediateReadError({
                itemId,
                message: `No intermediate found for ${passName}/${itemId} in run ${runId}`,
                passName,
              }),
            );
          }
          return value;
        }),

      readOptional: ({ itemId, passName, runId }) =>
        Effect.sync(() => {
          const value = store.get(key(runId, passName, itemId));
          return value ?? null;
        }),

      write: ({ itemId, output, passName, runId }) =>
        Effect.sync(() => {
          store.set(key(runId, passName, itemId), output);
        }),
    }),
  );

  return { layer, store };
};
