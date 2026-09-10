import { Effect, Layer, Schema } from "effect";

import type { MetadataFilter, Pipeline, PipelineParams } from "./types.js";

import { BigQueryClient } from "../bigquery/client.js";
import { BigQueryReadError } from "../bigquery/errors.js";
import { RawItemRowSchema } from "../bigquery/schema.js";
import { TransformerBQReader } from "./transformer-runner.js";

export const TransformerBQReaderLive = Layer.effect(
  TransformerBQReader,
  Effect.map(BigQueryClient, (client) => {
    const fullTableId = `${client.dataset}.${client.table}`;

    return {
      queryForPipeline: (pipeline: Pipeline, params: PipelineParams, since: null | string) =>
        Effect.gen(function* () {
          const query = pipeline.inputQuery(params);
          const conditions: string[] = [];
          const queryParams: Record<string, unknown> = {};

          if (since) {
            conditions.push("ingested_at > @since");
            queryParams.since = since;
          }
          if (query.source) {
            conditions.push("source = @source");
            queryParams.source = query.source;
          }
          if (query.contentType) {
            conditions.push("content_type = @contentType");
            queryParams.contentType = query.contentType;
          }
          if (query.publishedSince) {
            conditions.push("COALESCE(published_at, ingested_at) >= @publishedSince");
            queryParams.publishedSince = query.publishedSince;
          }
          if (query.categories && query.categories.length > 0) {
            conditions.push("category IN UNNEST(@categories)");
            queryParams.categories = query.categories;
          }
          if (query.includeContentTypes && query.includeContentTypes.length > 0) {
            conditions.push("content_type IN UNNEST(@includeContentTypes)");
            queryParams.includeContentTypes = query.includeContentTypes;
          }
          if (query.excludeContentTypes && query.excludeContentTypes.length > 0) {
            conditions.push("content_type NOT IN UNNEST(@excludeContentTypes)");
            queryParams.excludeContentTypes = query.excludeContentTypes;
          }

          // Metadata JSON filters (e.g., duration_seconds < 3600)
          if (query.metadataFilters) {
            for (const filter of query.metadataFilters) {
              const paramKey = `meta_${filter.field}`;
              const opSql = metadataOpToSql(filter.op);
              const cast = typeof filter.value === "number" ? "SAFE_CAST(" : "";
              const castEnd = typeof filter.value === "number" ? " AS FLOAT64)" : "";
              conditions.push(
                `${cast}JSON_VALUE(metadata, '$.${filter.field}')${castEnd} ${opSql} @${paramKey}`,
              );
              queryParams[paramKey] = filter.value;
            }
          }

          const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
          const limit = query.limit ?? 100;
          const sql = query.dedupBySourceItem
            ? `SELECT * EXCEPT(rn) FROM (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY source_item_id ORDER BY ingested_at DESC) AS rn
                FROM \`${fullTableId}\` ${whereClause}
              ) WHERE rn = 1 ORDER BY ingested_at DESC LIMIT @limit`
            : `SELECT * FROM \`${fullTableId}\` ${whereClause} ORDER BY ingested_at DESC LIMIT @limit`;

          const rows = yield* Effect.tryPromise({
            catch: (e) => new BigQueryReadError({ message: `BQ query failed: ${String(e)}` }),
            try: async () => {
              const [result] = await client.instance.query({
                params: { ...queryParams, limit },
                query: sql,
              });
              return result;
            },
          });

          return rows.map((row: unknown) => {
            const normalized = normalizeTimestamps(row);
            return Schema.decodeUnknownSync(RawItemRowSchema, { onExcessProperty: "ignore" })(normalized);
          });
        }),
    };
  }),
);

function isBigQueryTimestamp(val: unknown): val is { readonly value: string } {
  if (val == null || typeof val !== "object") return false;
  if (!("value" in val)) return false;
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- justified: narrowed via in-check above
  return typeof (val as Record<string, unknown>).value === "string";
}

function metadataOpToSql(op: MetadataFilter["op"]): string {
  switch (op) {
    case "eq":
      return "=";
    case "gt":
      return ">";
    case "gte":
      return ">=";
    case "lt":
      return "<";
    case "lte":
      return "<=";
  }
}

/** Coerce BigQuery SDK timestamp objects ({ value: string }) to plain ISO strings */
function normalizeTimestamps(row: unknown): unknown {
  if (!row || typeof row !== "object") return row;
  const record = toRecord(row);
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(record)) {
    if (isBigQueryTimestamp(val)) {
      out[key] = val.value;
    } else {
      out[key] = val;
    }
  }
  return out;
}

function toRecord(obj: object): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- single justified boundary for Object.entries
  return obj as Record<string, unknown>;
}
