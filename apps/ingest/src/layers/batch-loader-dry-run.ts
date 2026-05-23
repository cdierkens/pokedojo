import { Effect, Layer } from "effect";

import { BatchLoader } from "@pokedojo/ingest-framework/src/batch-loader.js";

/**
 * Dry-run BatchLoader — logs what would be written without touching Firestore.
 * Used for local test mode to validate the pipeline end-to-end.
 */
export const BatchLoaderDryRun = Layer.succeed(
  BatchLoader,
  BatchLoader.of({
    loadItems: (items) =>
      Effect.gen(function* () {
        yield* Effect.log(
          `[dry-run] Would write ${items.length} items: ${items.map((i) => i.docId).join(", ")}`
        );
        return { errors: [], failed: 0, written: items.length };
      }),
  })
);
