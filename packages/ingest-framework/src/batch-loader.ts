import { Context, Effect, Layer } from "effect";

import type { OutputItem } from "./types.js";

import { LoadError } from "./errors.js";

// --- Service Interface ---

export interface BatchLoader {
  readonly loadItems: (
    items: readonly OutputItem[]
  ) => Effect.Effect<LoadResult, LoadError>;
}

export interface LoadResult {
  readonly errors: readonly string[];
  readonly failed: number;
  readonly written: number;
}

export const BatchLoader =
  Context.GenericTag<BatchLoader>("@pokedojo/BatchLoader");

// --- Firestore Implementation ---

const BATCH_SIZE = 500;

/** Minimal Firestore-compatible interface for framework usage */
 
export interface IngestFirestoreClient {
  readonly db: {
    batch(): any; // eslint-disable-line @typescript-eslint/no-explicit-any
    collection(path: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
}

export const BatchLoaderLive = (client: IngestFirestoreClient) =>
  Layer.succeed(
    BatchLoader,
    BatchLoader.of({
      loadItems: (items) =>
        Effect.tryPromise({
          catch: (cause) =>
            new LoadError({
              errors: [String(cause)],
              failedCount: items.length,
              message: `Unexpected error during batch load: ${cause instanceof Error ? cause.message : String(cause)}`,
            }),
          try: async () => {
            let written = 0;
            let failed = 0;
            const errors: string[] = [];

            // Chunk into batches of 500 (Firestore limit)
            for (let i = 0; i < items.length; i += BATCH_SIZE) {
              const chunk = items.slice(i, i + BATCH_SIZE);
              const batch = client.db.batch();

              for (const item of chunk) {
                const ref = client.db
                  .collection(item.collection)
                  .doc(item.docId);
                batch.set(ref, item.data, { merge: true });
              }

              try {
                await batch.commit();
                written += chunk.length;
              } catch (err) {
                failed += chunk.length;
                errors.push(
                  `Batch write failed for chunk starting at index ${i}: ${err instanceof Error ? err.message : String(err)}`
                );
              }
            }

            return { errors, failed, written } satisfies LoadResult;
          },
        }),
    })
  );
