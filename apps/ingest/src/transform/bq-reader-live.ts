import { Effect, Layer } from "effect";

import type { MetadataFilter, Pipeline, PipelineInputQuery, PipelineParams } from "./types.js";

import { BigQueryClient } from "../bigquery/client.js";
import { BigQueryReadError } from "../bigquery/errors.js";
import { type LatestRawItemsQuery, readLatestRawItems } from "../bigquery/reader.js";
import { TransformerBQReader } from "./transformer-runner.js";

export function toPipelineReadQuery(query: PipelineInputQuery, since: null | string): LatestRawItemsQuery {
  const where: string[] = [];
  const params: Record<string, unknown> = {};

  if (query.publishedSince) {
    where.push("COALESCE(published_at, ingested_at) >= @publishedSince");
    params.publishedSince = query.publishedSince;
  }
  if (query.categories && query.categories.length > 0) {
    where.push("category IN UNNEST(@categories)");
    params.categories = [...query.categories];
  }
  for (const filter of query.metadataFilters ?? []) {
    const paramKey = `meta_${filter.field}`;
    const value = `JSON_VALUE(metadata, '$.${filter.field}')`;
    const lhs = typeof filter.value === "number" ? `SAFE_CAST(${value} AS FLOAT64)` : value;
    where.push(`${lhs} ${metadataOpToSql(filter.op)} @${paramKey}`);
    params[paramKey] = filter.value;
  }

  const allowlist = query.includeContentTypes && query.includeContentTypes.length > 0 ? query.includeContentTypes : undefined;
  const contentTypes = query.contentType
    ? (allowlist ?? [query.contentType]).filter((t) => t === query.contentType)
    : allowlist;

  return {
    limit: query.limit ?? 100,
    params,
    slice: {
      contentTypes,
      excludeContentTypes: query.excludeContentTypes,
      ingestedAfter: since ?? undefined,
      sources: query.source ? [query.source] : undefined,
    },
    where,
  };
}

export const TransformerBQReaderLive = Layer.effect(
  TransformerBQReader,
  Effect.map(BigQueryClient, (client) => ({
    queryForPipeline: (pipeline: Pipeline, params: PipelineParams, since: null | string) =>
      readLatestRawItems(client, toPipelineReadQuery(pipeline.inputQuery(params), since)).pipe(
        Effect.catchTag("BigQueryDecodeError", (e) => Effect.fail(new BigQueryReadError({ message: e.message }))),
      ),
  })),
);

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
