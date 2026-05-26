/**
 * BigQuery client — Effect Layer providing authenticated BigQuery access.
 */
import { BigQuery } from "@google-cloud/bigquery";
import { Context, Layer } from "effect";

export interface BigQueryClient {
  readonly dataset: string;
  readonly instance: BigQuery;
  readonly table: string;
}

export const BigQueryClient = Context.GenericTag<BigQueryClient>(
  "@pokedojo/BigQueryClient",
);

/** Live BigQuery client using ADC (Application Default Credentials) */
export const BigQueryClientLive = Layer.succeed(BigQueryClient, {
  dataset: process.env.BIGQUERY_DATASET ?? "pokedojo_ingest",
  instance: new BigQuery({
    projectId: process.env.GOOGLE_CLOUD_PROJECT,
  }),
  table: process.env.BIGQUERY_TABLE ?? "raw_items",
});

/** Test BigQuery client layer (inject a mock instance) */
export function BigQueryClientTest(mock: Partial<BigQueryClient>): Layer.Layer<BigQueryClient> {
  return Layer.succeed(BigQueryClient, {
    dataset: mock.dataset ?? "test_dataset",
    instance: mock.instance ?? new BigQuery(),
    table: mock.table ?? "test_table",
  });
}
