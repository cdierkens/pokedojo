// Production entry. Mirrors `react-router-serve` but enables `trust proxy` so
// `request.url` reflects the https origin behind Cloud Run's TLS terminator —
// React Router's action CSRF check compares it against the `origin` header.
import { createRequestHandler } from "@react-router/express";
import compression from "compression";
import express from "express";

const build = await import("./build/server/index.js");
const port = Number(process.env.PORT ?? 3000);

const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024; // Matches MAX_REQUEST_BODY_BYTES in app/lib/request-body.ts.

const app = express();
app.set("trust proxy", true);
app.disable("x-powered-by");
app.use((request, response, next) => {
  const declared = Number(request.headers["content-length"] ?? "0");
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BODY_BYTES) {
    response.status(413).type("text/plain").send("Payload Too Large");
    return;
  }
  next();
});
app.use(compression());
app.use("/assets", express.static("build/client/assets", { immutable: true, maxAge: "1y" }));
app.use(express.static("build/client", { maxAge: "1h" }));
app.all("/{*splat}", createRequestHandler({ build, mode: process.env.NODE_ENV }));

const server = app.listen(port, () => {
  process.stdout.write(`[web] listening on http://localhost:${port}\n`);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => server.close());
}
