/**
 * Ingest server entrypoint.
 *
 * Modes:
 *   --dry-run   Uses no-op BatchLoader (logs instead of writing to Firestore)
 *   default     Uses Firestore BatchLoader (requires GOOGLE_CLOUD_PROJECT env)
 *
 * Start locally:
 *   pnpm --filter @pokedojo/ingest start --dry-run
 *
 * Test with curl:
 *   curl http://localhost:8080/health
 *   curl -X POST http://localhost:8080/dispatch -H 'Content-Type: application/json' -d '{"source":"tcgdex-cards"}'
 */
import { getDb } from "@pokedojo/db";
import { BatchLoaderLive } from "@pokedojo/ingest-framework/src/batch-loader.js";
import { Effect, Layer, Logger, LogLevel } from "effect";

import { BatchLoaderDryRun } from "./layers/batch-loader-dry-run.js";
import { HttpLive } from "./server.js";
import { Dispatcher, makeLocalDispatcher } from "./services/dispatcher.js";

// --- Parse CLI flags ---

const isDryRun = process.argv.includes("--dry-run");

// --- Layers ---

const DispatcherLive = Layer.succeed(Dispatcher, makeLocalDispatcher);

const BatchLoaderLayer = isDryRun
  ? BatchLoaderDryRun
  : BatchLoaderLive({ db: getDb() });

const AppLayer = Layer.mergeAll(DispatcherLive, BatchLoaderLayer);

// --- Boot ---

const program = Layer.launch(Layer.provide(HttpLive, AppLayer));

Effect.runFork(
  program.pipe(
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Debug),
    Effect.tapErrorCause(Effect.logError)
  )
);

console.log(
  `🚀 Ingest server starting on :${process.env.PORT ?? "8080"} (${isDryRun ? "dry-run" : "live"} mode)`
);
