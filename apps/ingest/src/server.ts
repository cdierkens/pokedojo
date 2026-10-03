import { HttpMiddleware, HttpRouter, HttpServer, HttpServerResponse } from "@effect/platform";
import { NodeHttpServer } from "@effect/platform-node";
import { Effect, Layer, Option } from "effect";
import { createServer } from "node:http";

import { cardFunctionIndexerHandler } from "./handlers/card-function-indexer.js";
import { compactHandler } from "./handlers/compact.js";
import { dispatchHandler } from "./handlers/dispatch.js";
import { statusHandler } from "./handlers/status.js";
import { sweepHandler } from "./handlers/sweep.js";
import { transformHandler } from "./handlers/transform.js";
import { workHandler } from "./handlers/work.js";

// --- Trace Correlation Middleware ---

const GCP_PROJECT = "pokemon-496719";

/**
 * Middleware that annotates all logs with Cloud Trace correlation fields.
 * When a span is active (from @effect/opentelemetry), this adds:
 * - logging.googleapis.com/trace — links log entry to Cloud Trace
 * - logging.googleapis.com/spanId — links to specific span
 */
const withTraceCorrelation = HttpMiddleware.make((app) =>
  Effect.gen(function* () {
    const span = yield* Effect.currentSpan.pipe(Effect.option);
    if (Option.isSome(span)) {
      return yield* app.pipe(
        Effect.annotateLogs({
          "logging.googleapis.com/spanId": span.value.spanId,
          "logging.googleapis.com/trace": `projects/${GCP_PROJECT}/traces/${span.value.traceId}`,
        }),
      );
    }
    return yield* app;
  })
);

// --- Router ---

const router = HttpRouter.empty.pipe(
  HttpRouter.get("/health", Effect.succeed(HttpServerResponse.text("ok"))),
  HttpRouter.get("/status", statusHandler),
  HttpRouter.post("/dispatch", dispatchHandler),
  HttpRouter.post("/sweep", sweepHandler),
  HttpRouter.post("/compact", compactHandler),
  HttpRouter.post("/work", workHandler),
  HttpRouter.post("/transform/card-function-indexer", cardFunctionIndexerHandler),
  HttpRouter.post("/transform/:pipeline", transformHandler),
);

// --- Server Layer ---

const port = parseInt(process.env.PORT ?? "8080", 10);

const ServerLive = NodeHttpServer.layer(createServer, { port });

const HttpLive = HttpServer.serve(router, withTraceCorrelation).pipe(
  HttpMiddleware.withTracerDisabledForUrls(["/health"]),
  Layer.provide(ServerLive)
);

export { HttpLive, router };
