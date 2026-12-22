/**
 * Reads of `raw_items`. Every query runs over `latestRawItems`, so callers only
 * ever see the newest row per identity.
 */
import { Context, Effect, Layer, Schema } from "effect";

import type { RawItemsSlice } from "./raw-items.js";
import type { RawItemRow } from "./schema.js";

import { BigQueryClient } from "./client.js";
import { BigQueryDecodeError, BigQueryReadError } from "./errors.js";
import { latestRawItems } from "./raw-items.js";
import { RawItemRowSchema } from "./schema.js";

export interface LatestRawItemsQuery {
  readonly limit?: number;
  /** Defaults to ingested_at. */
  readonly orderBy?: "ingested_at" | "published_at";
  /** Bind values for `where`. Keys must not start with `ri_`. */
  readonly params?: Record<string, unknown>;
  /** Pre-dedupe slice: identity columns and ingested_at bounds only. */
  readonly slice?: RawItemsSlice;
  /** Conditions on the deduplicated rows (metadata, published_at, category, ...). */
  readonly where?: readonly string[];
}

const decodeRows = Schema.decodeUnknown(Schema.Array(RawItemRowSchema), { onExcessProperty: "ignore" });

/** Newest row per identity matching the query, most recently ingested first. */
export const readLatestRawItems = (
  client: BigQueryClient,
  query: LatestRawItemsQuery,
): Effect.Effect<readonly RawItemRow[], BigQueryDecodeError | BigQueryReadError> => {
  const relation = latestRawItems(client, query.slice);
  const where = query.where && query.where.length > 0 ? query.where.join(" AND ") : "TRUE";
  const orderBy = query.orderBy === "published_at" ? "COALESCE(published_at, ingested_at)" : (query.orderBy ?? "ingested_at");
  const sql = `SELECT * FROM ${relation.sql} WHERE ${where} ORDER BY ${orderBy} DESC LIMIT @limit`;
  const params = { ...query.params, ...relation.params, limit: query.limit ?? 1000 };

  return Effect.tryPromise({
    catch: (e) => new BigQueryReadError({ message: `BigQuery query failed: ${String(e)}` }),
    try: async () => {
      const [rows] = await client.instance.query({ params, query: sql });
      return rows;
    },
  }).pipe(
    Effect.flatMap((rows) =>
      decodeRows(rows).pipe(
        Effect.mapError((e) => new BigQueryDecodeError({ message: `Failed to decode rows: ${e.message}` })),
      ),
    ),
  );
};

// --- Curation reader service ---

export interface BigQueryReader {
  readonly queryLatestPerItem: (
    params: QueryParams,
  ) => Effect.Effect<readonly RawItemRow[], BigQueryDecodeError | BigQueryReadError>;
}

export interface QueryParams {
  readonly category?: string;
  readonly includeContentTypes?: readonly string[];
  readonly limit?: number;
  readonly publishedSince?: Date;
  readonly publishedUntil?: Date;
  readonly since?: Date;
  readonly source?: string;
  readonly until?: Date;
}

export const BigQueryReader = Context.GenericTag<BigQueryReader>("@pokedojo/BigQueryReader");

export function toLatestRawItemsQuery(params: QueryParams): LatestRawItemsQuery {
  const where: string[] = [];
  const bind: Record<string, unknown> = {};
  if (params.publishedSince) {
    where.push("COALESCE(published_at, ingested_at) >= @publishedSince");
    bind.publishedSince = params.publishedSince.toISOString();
  }
  if (params.publishedUntil) {
    where.push("COALESCE(published_at, ingested_at) < @publishedUntil");
    bind.publishedUntil = params.publishedUntil.toISOString();
  }
  if (params.category) {
    where.push("category = @category");
    bind.category = params.category;
  }
  return {
    limit: params.limit,
    params: bind,
    slice: {
      contentTypes: params.includeContentTypes && params.includeContentTypes.length > 0 ? params.includeContentTypes : undefined,
      ingestedBefore: params.until,
      ingestedSince: params.since,
      sources: params.source ? [params.source] : undefined,
    },
    where,
  };
}

export const BigQueryReaderLive = Layer.effect(
  BigQueryReader,
  Effect.map(BigQueryClient, (client) => ({
    queryLatestPerItem: (params: QueryParams) => readLatestRawItems(client, toLatestRawItemsQuery(params)),
  })),
);
