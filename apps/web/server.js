// Production entry. Mirrors `react-router-serve` but enables `trust proxy` so
// `request.url` reflects the https origin behind Cloud Run's TLS terminator —
// React Router's action CSRF check compares it against the `origin` header.
import { createRequestHandler } from "@react-router/express";
import compression from "compression";
import express from "express";

import { createDeclaredLengthGuard } from "./server-request-guard.js";

if (process.env.NODE_ENV === "production") {
  process.exit(1);
}

const build = await import("./build/server/index.js");
const port = Number(process.env.PORT ?? 3000);

const app = express();
app.set("trust proxy", true);
app.disable("x-powered-by");
app.use(createDeclaredLengthGuard());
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
