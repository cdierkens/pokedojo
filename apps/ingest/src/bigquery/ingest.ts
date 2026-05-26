/**
 * BigQueryIngest — writes enriched items to the raw_items table via load jobs.
 */
import { Context, Effect, Layer } from "effect";

import type { RawItemRow } from "./schema.js";

import { BigQueryClient } from "./client.js";
import { BigQueryAuthError, BigQueryWriteError } from "./errors.js";

// --- Service interface ---

export interface BigQueryIngest {
  readonly loadItems: (
    items: readonly RawItemRow[],
    runId: string,
  ) => Effect.Effect<LoadResult, BigQueryAuthError | BigQueryWriteError>;
}

export interface LoadResult {
  readonly insertedCount: number;
  readonly skippedCount: number;
}

export const BigQueryIngest = Context.GenericTag<BigQueryIngest>(
  "@pokedojo/BigQueryIngest",
);

// --- Live implementation ---

export const BigQueryIngestLive = Layer.effect(
  BigQueryIngest,
  Effect.map(BigQueryClient, (client) => ({
    loadItems: (
      items: readonly RawItemRow[],
      _runId: string,
    ): Effect.Effect<LoadResult, BigQueryAuthError | BigQueryWriteError> => {
      if (items.length === 0) {
        return Effect.succeed({ insertedCount: 0, skippedCount: 0 });
      }

      // Deduplicate within the batch by row_id
      const seen = new Set<string>();
      const unique: RawItemRow[] = [];
      let skipped = 0;
      for (const item of items) {
        if (seen.has(item.row_id)) {
          skipped++;
        } else {
          seen.add(item.row_id);
          unique.push(item);
        }
      }

      return Effect.tryPromise({
        catch: (e) =>
          new BigQueryWriteError({
            failedRows: unique.length,
            message: `BigQuery insert failed: ${String(e)}`,
          }),
        try: async () => {
          const table = client.instance
            .dataset(client.dataset)
            .table(client.table);

          // BigQuery JSON columns require metadata as a JSON string for streaming inserts
          const rows = unique.map((item) => ({
            ...item,
            metadata:
              item.metadata != null
                ? JSON.stringify(item.metadata)
                : null,
          }));

          await table.insert(rows, {
            ignoreUnknownValues: false,
            skipInvalidRows: true,
          });

          return { insertedCount: unique.length, skippedCount: skipped };
        },
      });
    },
  })),
);
