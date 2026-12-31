// @vitest-environment node
import type { ClientRequest, IncomingHttpHeaders, Server } from "node:http";

import { Effect } from "effect";
import express from "express";
import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import {
  createDeclaredLengthGuard,
  MAX_DECLARED_BODY_BYTES,
  MAX_GUARD_DRAIN_MS,
} from "../../server-request-guard.js";

type ClientOutcome =
  | {
      readonly body: string;
      readonly headers: IncomingHttpHeaders;
      readonly kind: "response";
      readonly status: number;
    }
  | { readonly error: string; readonly kind: "error" }
  | { readonly kind: "timeout" };

const CLIENT_TIMEOUT_MS = 10_000;
const CHUNK_SIZE = 512;

const activeRequests = new Set<ClientRequest>();
const activeTimers = new Set<ReturnType<typeof setTimeout>>();
let server: Server | undefined;

const listen = (httpServer: Server): Effect.Effect<void> =>
  Effect.async<void, never>((resume) => {
    httpServer.listen(0, "127.0.0.1", () => {
      resume(Effect.void);
    });
  });

const closeServer = (httpServer: Server): Effect.Effect<void> =>
  Effect.async<void, never>((resume) => {
    httpServer.close(() => {
      resume(Effect.void);
    });
  });

const sendDeclared = (
  port: number,
  body: Buffer,
  options: {
    readonly chunkSize: number;
    readonly declaredLength?: number;
    readonly end: boolean;
    readonly timeoutMs: number;
  },
): Effect.Effect<ClientOutcome> =>
  Effect.async<ClientOutcome, never>((resume) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      activeTimers.delete(timer);
      timer = undefined;
    };
    const request = httpRequest(
      {
        agent: false,
        headers: {
          "Content-Length": String(options.declaredLength ?? body.byteLength),
          "Content-Type": "application/json",
          Origin: `http://127.0.0.1:${port}`,
          "Sec-Fetch-Site": "same-origin",
        },
        hostname: "127.0.0.1",
        method: "POST",
        path: "/guard",
        port,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
        });
        response.on("end", () => {
          settle({
            body: Buffer.concat(chunks).toString("utf8"),
            headers: response.headers,
            kind: "response",
            status: response.statusCode ?? 0,
          });
        });
      },
    );
    const settle = (outcome: ClientOutcome) => {
      if (settled) return;
      settled = true;
      finish();
      request.destroy();
      activeRequests.delete(request);
      resume(Effect.succeed(outcome));
    };
    activeRequests.add(request);
    request.on("error", (error) => {
      settle({ error: error.message, kind: "error" });
    });
    timer = setTimeout(() => {
      settle({ kind: "timeout" });
    }, options.timeoutMs);
    activeTimers.add(timer);
    let offset = 0;
    const writeNext = () => {
      if (settled) return;
      if (offset >= body.byteLength) {
        if (options.end) request.end();
        return;
      }
      const next = body.subarray(offset, Math.min(offset + options.chunkSize, body.byteLength));
      offset += next.byteLength;
      if (request.write(next)) {
        writeNext();
      } else {
        request.once("drain", writeNext);
      }
    };
    writeNext();
  });

afterEach(async () => {
  for (const request of activeRequests) request.destroy();
  activeRequests.clear();
  for (const timer of activeTimers) clearTimeout(timer);
  activeTimers.clear();
  if (server?.listening) {
    await Effect.runPromise(closeServer(server));
  }
  server = undefined;
});

const startGuardServer = async (options?: {
  readonly drainDeadlineMs?: number;
  readonly maxBytes?: number;
}): Promise<{ readonly nextCalls: () => number; readonly port: number }> => {
  let nextCalls = 0;
  const app = express();
  app.use(options === undefined ? createDeclaredLengthGuard() : createDeclaredLengthGuard(options));
  app.post("/guard", (request, response) => {
    nextCalls += 1;
    request.resume();
    request.once("end", () => {
      response.status(204).end();
    });
  });
  const startedServer = createServer(app);
  server = startedServer;
  await Effect.runPromise(listen(startedServer));
  const address = startedServer.address();
  assert(address !== null && typeof address !== "string");
  return { nextCalls: () => nextCalls, port: address.port };
};

describe("server request guard", () => {
  it("locks guard limits and passes declared bodies at or under the limit to next", async () => {
    expect(MAX_DECLARED_BODY_BYTES).toBe(8 * 1024 * 1024);
    expect(MAX_GUARD_DRAIN_MS).toBe(5_000);
    const { nextCalls, port } = await startGuardServer();
    const outcome = await Effect.runPromise(
      sendDeclared(port, Buffer.alloc(512, 0x78), {
        chunkSize: CHUNK_SIZE,
        end: true,
        timeoutMs: CLIENT_TIMEOUT_MS,
      }),
    );
    assert(outcome.kind === "response", "expected the under-limit request to receive a response");
    expect(outcome.status).toBe(204);
    expect(nextCalls()).toBe(1);
  });

  it("drains default over-8-MiB declared streaming body and returns 413", async () => {
    const { nextCalls, port } = await startGuardServer();
    const outcome = await Effect.runPromise(
      sendDeclared(port, Buffer.alloc(MAX_DECLARED_BODY_BYTES + 1, 0x78), {
        chunkSize: 64 * 1024,
        end: true,
        timeoutMs: CLIENT_TIMEOUT_MS,
      }),
    );
    assert(outcome.kind === "response", "expected the over-limit request to receive a response");
    expect(outcome.status).toBe(413);
    expect(outcome.body).toBe("Payload Too Large");
    expect(outcome.headers["content-type"] ?? "").toContain("text/plain");
    expect(nextCalls()).toBe(0);
  });

  it("closes request when guard drain deadline expires", async () => {
    const { nextCalls, port } = await startGuardServer({ drainDeadlineMs: 50, maxBytes: 1024 });
    const started = Date.now();
    const outcome = await Effect.runPromise(
      sendDeclared(port, Buffer.alloc(2048, 0x78), {
        chunkSize: CHUNK_SIZE,
        declaredLength: 4096,
        end: false,
        timeoutMs: 1_000,
      }),
    );
    expect(outcome.kind).toBe("error");
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(nextCalls()).toBe(0);
  });
});
