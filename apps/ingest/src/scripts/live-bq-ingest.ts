/**
 * Live BigQueryIngest for promise-based scripts. The writer holds a gRPC stream
 * open, so scripts must call `disposeLiveBigQueryIngest` when done.
 */
import { Layer, ManagedRuntime } from "effect";

import { BigQueryClientLive } from "../bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive } from "../bigquery/ingest.js";

let runtime: ManagedRuntime.ManagedRuntime<BigQueryIngest, never> | undefined;

export function disposeLiveBigQueryIngest(): Promise<void> {
  return runtime ? runtime.dispose() : Promise.resolve();
}

export function liveBigQueryIngest(): Promise<BigQueryIngest> {
  runtime ??= ManagedRuntime.make(BigQueryIngestLive.pipe(Layer.provide(BigQueryClientLive)));
  return runtime.runPromise(BigQueryIngest);
}
