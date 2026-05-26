/**
 * BigQueryReader — queries raw_items for the curation pipeline.
 */
import { Context, Effect, Layer, Schema } from "effect";

import type { RawItemRow } from "./schema.js";

import { BigQueryClient } from "./client.js";
import { BigQueryDecodeError, BigQueryReadError } from "./errors.js";
import { RawItemRowSchema } from "./schema.js";

// --- Service interface ---

export interface BigQueryReader {
  readonly queryItems: (
    params: QueryParams,
  ) => Effect.Effect<readonly RawItemRow[], BigQueryDecodeError | BigQueryReadError>;
  readonly queryLatestPerItem: (
    params: QueryParams,
  ) => Effect.Effect<readonly RawItemRow[], BigQueryDecodeError | BigQueryReadError>;
}

export interface QueryParams {
  readonly category?: string;
  readonly limit?: number;
  readonly since: Date;
  readonly source?: string;
  readonly until?: Date;
}

export const BigQueryReader = Context.GenericTag<BigQueryReader>(
  "@pokedojo/BigQueryReader",
);

// --- Live implementation ---

export const BigQueryReaderLive = Layer.effect(
  BigQueryReader,
  Effect.map(BigQueryClient, (client) => {
    const fullTableId = `${client.dataset}.${client.table}`;

    function buildWhereClause(params: QueryParams): { clause: string; queryParams: Record<string, unknown> } {
      const conditions: string[] = ["ingested_at >= @since"];
      const queryParams: Record<string, unknown> = {
        since: params.since.toISOString(),
      };

      if (params.until) {
        conditions.push("ingested_at < @until");
        queryParams.until = params.until.toISOString();
      }
      if (params.source) {
        conditions.push("source = @source");
        queryParams.source = params.source;
      }
      if (params.category) {
        conditions.push("category = @category");
        queryParams.category = params.category;
      }

      return { clause: conditions.join(" AND "), queryParams };
    }

    return {
      queryItems: (
        params: QueryParams,
      ): Effect.Effect<readonly RawItemRow[], BigQueryDecodeError | BigQueryReadError> => {
        const { clause, queryParams } = buildWhereClause(params);
        const limit = params.limit ?? 1000;
        const sql = `SELECT * FROM \`${fullTableId}\` WHERE ${clause} ORDER BY ingested_at DESC LIMIT @limit`;

        return Effect.tryPromise({
          catch: (e) =>
            new BigQueryReadError({
              message: `BigQuery query failed: ${String(e)}`,
            }),
          try: async () => {
            const [rows] = await client.instance.query({
              params: { ...queryParams, limit },
              query: sql,
            });
            return rows;
          },
        }).pipe(
          Effect.flatMap((rows) => decodeRows(rows)),
        );
      },

      queryLatestPerItem: (
        params: QueryParams,
      ): Effect.Effect<readonly RawItemRow[], BigQueryDecodeError | BigQueryReadError> => {
        const { clause, queryParams } = buildWhereClause(params);
        const limit = params.limit ?? 1000;
        // Dedup: keep the most recent observation per source_item_id
        const sql = `
          SELECT * FROM (
            SELECT *, ROW_NUMBER() OVER (
              PARTITION BY source_item_id
              ORDER BY ingested_at DESC
            ) AS rn
            FROM \`${fullTableId}\`
            WHERE ${clause}
          )
          WHERE rn = 1
          ORDER BY ingested_at DESC
          LIMIT @limit
        `;

        return Effect.tryPromise({
          catch: (e) =>
            new BigQueryReadError({
              message: `BigQuery dedup query failed: ${String(e)}`,
            }),
          try: async () => {
            const [rows] = await client.instance.query({
              params: { ...queryParams, limit },
              query: sql,
            });
            return rows;
          },
        }).pipe(
          Effect.flatMap((rows) => decodeRows(rows)),
        );
      },
    };
  }),
);

// --- Internal ---

function decodeRows(
  rows: unknown[],
): Effect.Effect<readonly RawItemRow[], BigQueryDecodeError> {
  return Effect.try({
    catch: (e) =>
      new BigQueryDecodeError({
        message: `Failed to decode BigQuery rows: ${String(e)}`,
      }),
    try: () =>
      rows.map((row) => {
        const decoded = Schema.decodeUnknownSync(RawItemRowSchema, {
          onExcessProperty: "ignore",
        })(row);
        return decoded;
      }),
  });
}
