import { HttpMiddleware, HttpRouter, HttpServer, HttpServerResponse } from "@effect/platform";
import { NodeHttpServer } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { createServer } from "node:http";

import { dispatchHandler } from "./handlers/dispatch.js";
import { statusHandler } from "./handlers/status.js";
import { sweepHandler } from "./handlers/sweep.js";
import { transformHandler } from "./handlers/transform.js";
import { workHandler } from "./handlers/work.js";

// --- Router ---

const router = HttpRouter.empty.pipe(
  HttpRouter.get("/health", Effect.succeed(HttpServerResponse.text("ok"))),
  HttpRouter.get("/status", statusHandler),
  HttpRouter.post("/dispatch", dispatchHandler),
  HttpRouter.post("/sweep", sweepHandler),
  HttpRouter.post("/work", workHandler),
  HttpRouter.post("/transform/:pipeline", transformHandler),
);

// --- Server Layer ---

const port = parseInt(process.env.PORT ?? "8080", 10);

const ServerLive = NodeHttpServer.layer(createServer, { port });

const HttpLive = HttpServer.serve(router).pipe(
  HttpMiddleware.withTracerDisabledForUrls(["/health"]),
  Layer.provide(ServerLive)
);

export { HttpLive, router };
