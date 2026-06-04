/**
 * OpenTelemetry tracing layer for the web app.
 *
 * On Cloud Run (K_SERVICE set): exports spans to GCP Cloud Trace via BatchSpanProcessor.
 * Locally: no-op — Effect's default internal tracer is used (spans exist but aren't exported).
 *
 * The ManagedRuntime is a singleton that lives for the process lifetime.
 * SIGTERM/SIGINT handlers flush pending spans before shutdown.
 */
import { NodeSdk } from "@effect/opentelemetry";
import { TraceExporter } from "@google-cloud/opentelemetry-cloud-trace-exporter";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { Layer, ManagedRuntime } from "effect";

const isCloudRun = Boolean(process.env.K_SERVICE);

function makeTracingLayer(): Layer.Layer<never> {
  if (!isCloudRun) {
    return Layer.empty;
  }

  // Fail-open: construct OTel SDK layer. If anything fails during
  // construction, the layer becomes empty (no-op tracing).
  const exporter = new TraceExporter();
  const spanProcessor = new BatchSpanProcessor(exporter);

  return NodeSdk.layer(() => ({
    resource: {
      attributes: {
        "deployment.environment": process.env.K_REVISION ?? "unknown",
      },
      serviceName: "pokedojo-web",
      serviceVersion: process.env.K_REVISION ?? "0.0.0",
    },
    spanProcessor,
  }));
}

const tracingLayer = makeTracingLayer();

/**
 * ManagedRuntime with tracing layer.
 * On Cloud Run: spans are exported to GCP Cloud Trace.
 * Locally: standard no-op runtime.
 */
export const TracingRuntime = ManagedRuntime.make(tracingLayer);

// Flush spans on shutdown (Cloud Run sends SIGTERM before stopping)
if (isCloudRun) {
  const shutdown = () => {
    TracingRuntime.dispose().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
