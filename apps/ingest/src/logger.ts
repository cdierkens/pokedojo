/**
 * Structured logging configuration for the ingest pipeline.
 *
 * - In GCP (Cloud Run): outputs JSON compatible with Cloud Logging
 * - Locally: outputs human-readable pretty logs
 *
 * Detection: Cloud Run sets `K_SERVICE` env var automatically.
 */
import { Cause, Chunk, HashMap, Layer, List, Logger, Option } from "effect";

const LOG_LEVEL_TO_SEVERITY: Record<string, string> = {
  ALL: "DEFAULT",
  DEBUG: "DEBUG",
  ERROR: "ERROR",
  FATAL: "CRITICAL",
  INFO: "INFO",
  TRACE: "DEBUG",
  WARN: "WARNING",
};

/**
 * Custom JSON logger that outputs Cloud Logging-compatible structured JSON.
 *
 * Format: one JSON object per line with `severity`, `message`, and flat annotation fields.
 * Cloud Logging automatically parses `severity` from JSON payloads on stdout.
 */
const cloudLogger = Logger.make(({ annotations, cause, date, logLevel, message, spans }) => {
  const severity = LOG_LEVEL_TO_SEVERITY[logLevel.label] ?? "DEFAULT";

  // Flatten annotations into top-level fields for easy Cloud Logging filtering
  const flatAnnotations: Record<string, unknown> = {};
  for (const [key, value] of HashMap.toEntries(annotations)) {
    flatAnnotations[key] = value;
  }

  // Render Effect Cause chain when non-empty
  if (!Cause.isEmpty(cause)) {
    flatAnnotations.cause = Cause.pretty(cause);
    const failures = Cause.failures(cause);
    const first = Chunk.head(failures);
    if (Option.isSome(first)) {
      const err: unknown = first.value;
      if (err != null && typeof err === "object") {
        if ("_tag" in err) flatAnnotations["error._tag"] = err._tag;
        if ("message" in err) flatAnnotations["error.message"] = err.message;
        if ("operation" in err) flatAnnotations["error.operation"] = err.operation;
        if ("source" in err) flatAnnotations["error.source"] = err.source;
      }
    }
  }

  // Render log span durations for timing visibility
  if (List.isCons(spans)) {
    flatAnnotations.spans = List.toArray(spans).map((s) => ({
      durationMs: date.getTime() - s.startTime,
      label: s.label,
    }));
  }

  const messageStr = List.isList(message)
    ? List.toArray(message).join(" ")
    : String(message);

  const entry = {
    ...flatAnnotations,
    message: messageStr,
    severity,
    timestamp: date.toISOString(),
  };

  globalThis.process.stdout.write(JSON.stringify(entry) + "\n");
});

const CloudLoggerLayer = Logger.replace(Logger.defaultLogger, cloudLogger);

/**
 * Returns the appropriate logger layer based on environment.
 * - Cloud Run (K_SERVICE set): structured JSON for Cloud Logging
 * - Local dev: human-readable pretty format
 */
export const makeAppLogger = (): Layer.Layer<never> => {
  const isGCP = Boolean(process.env.K_SERVICE);
  return isGCP ? CloudLoggerLayer : Logger.pretty;
};
