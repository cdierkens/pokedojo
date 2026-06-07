/**
 * OpenTelemetry tracing layer for the ingest pipeline.
 *
 * On Cloud Run (K_SERVICE set): exports spans to GCP Cloud Trace via BatchSpanProcessor.
 * Locally: no-op — Effect's default internal tracer is used (spans exist but aren't exported).
 *
 * Provided as a Layer in main.ts alongside the existing logger.
 * @effect/platform HTTP server auto-creates spans per request when a Tracer is available.
 */
import { NodeSdk } from "@effect/opentelemetry";
import { TraceExporter } from "@google-cloud/opentelemetry-cloud-trace-exporter";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { Layer } from "effect";

const isCloudRun = Boolean(process.env.K_SERVICE);

export function makeTracingLayer(): Layer.Layer<never> {
  if (!isCloudRun) {
    return Layer.empty;
  }

  const exporter = new TraceExporter();
  const spanProcessor = new BatchSpanProcessor(exporter);

  return NodeSdk.layer(() => ({
    resource: {
      attributes: {
        "deployment.environment": process.env.K_REVISION ?? "unknown",
      },
      serviceName: "pokedojo-ingest",
      serviceVersion: process.env.K_REVISION ?? "0.0.0",
    },
    spanProcessor,
  }));
}
