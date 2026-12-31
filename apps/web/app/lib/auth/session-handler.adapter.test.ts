// @vitest-environment node
import type { ClientRequest, IncomingHttpHeaders, IncomingMessage, Server } from "node:http";

import { createReadableStreamFromReadable } from "@react-router/node";
import { Effect, Layer } from "effect";
import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { IdentityVerifier } from "./identity.server";
import { handleSessionRequest } from "./session-handler.server";

type ClientOutcome =
  | {
      readonly body: string;
      readonly headers: IncomingHttpHeaders;
      readonly ok: true;
      readonly status: number;
      readonly uploadedBytes: number;
    }
  | { readonly error: string; readonly ok: false; readonly uploadedBytes: number };

type DuplexRequestInit = RequestInit & { readonly duplex: "half" };

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const CHUNK_SIZE = 512;
const CLIENT_TIMEOUT_MS = 10_000;

const buildRequest = (req: IncomingMessage): Request => {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.append(key, value);
    }
  }
  const init: DuplexRequestInit = {
    body: createReadableStreamFromReadable(req),
    duplex: "half",
    headers,
    method: req.method ?? "POST",
  };
  return new Request(`http://${req.headers.host ?? "127.0.0.1"}${req.url ?? "/auth/session"}`, init);
};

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

const send = (port: number, headers: Record<string, string>, body: Buffer): Effect.Effect<ClientOutcome> =>
  Effect.async<ClientOutcome, never>((resume) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let uploadedBytes = 0;
    let uploadDone = false;
    let responseOutcome:
      | undefined
      | {
          readonly body: string;
          readonly headers: IncomingHttpHeaders;
          readonly status: number;
        };
    const finish = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      activeTimers.delete(timer);
      timer = undefined;
    };
    const request = httpRequest(
      {
        agent: false,
        headers,
        hostname: "127.0.0.1",
        method: "POST",
        path: "/auth/session",
        port,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
        });
        response.on("end", () => {
          responseOutcome = {
            body: Buffer.concat(chunks).toString("utf8"),
            headers: response.headers,
            status: response.statusCode ?? 0,
          };
          maybeSettleResponse();
        });
      },
    );

    function settle(outcome: ClientOutcome) {
      if (settled) return;
      settled = true;
      finish();
      request.destroy();
      activeRequests.delete(request);
      resume(Effect.succeed(outcome));
    }

    function maybeSettleResponse() {
      if (responseOutcome === undefined || !uploadDone) return;
      settle({
        body: responseOutcome.body,
        headers: responseOutcome.headers,
        ok: true,
        status: responseOutcome.status,
        uploadedBytes,
      });
    }

    activeRequests.add(request);
    request.on("error", (error) => {
      settle({ error: error.message, ok: false, uploadedBytes });
    });
    request.on("finish", () => {
      uploadDone = true;
      maybeSettleResponse();
    });
    timer = setTimeout(() => {
      settle({ error: "timeout", ok: false, uploadedBytes });
    }, CLIENT_TIMEOUT_MS);
    activeTimers.add(timer);
    let offset = 0;
    const writeNext = () => {
      if (settled) return;
      if (offset >= body.byteLength) {
        request.end();
        return;
      }
      const next = body.subarray(offset, Math.min(offset + CHUNK_SIZE, body.byteLength));
      offset += next.byteLength;
      uploadedBytes += next.byteLength;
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

const uploadBody = (): Buffer => {
  const raw = JSON.stringify({ idToken: "x".repeat(MAX_UPLOAD_BYTES - 14) });
  const bytes = Buffer.from(raw);
  assert.equal(bytes.byteLength, MAX_UPLOAD_BYTES);
  return bytes;
};

const startSessionServer = async (): Promise<{ readonly calls: () => number; readonly port: number }> => {
  let calls = 0;
  const SpyVerifier = Layer.succeed(IdentityVerifier, {
    createSession: () => {
      calls += 1;
      return Effect.succeed("session:alice");
    },
    verifySession: () => Effect.succeed({ email: null, isAnonymous: false, uid: "spy" }),
  });
  const startedServer = createServer(async (req, res) => {
    const response = await Effect.runPromise(
      handleSessionRequest(buildRequest(req)).pipe(Effect.provide(SpyVerifier)),
    );
    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    res.end(await response.text());
  });
  server = startedServer;
  await Effect.runPromise(listen(startedServer));
  const address = startedServer.address();
  assert(address !== null && typeof address !== "string");
  return { calls: () => calls, port: address.port };
};

describe("session handler Node adapter", () => {
  it("returns 413 for a continuing chunked upload that ends within the drain window and serves a fresh follow-up request", async () => {
    const { calls, port } = await startSessionServer();
    const origin = `http://127.0.0.1:${port}`;
    const headers = {
      "Content-Type": "application/json",
      Origin: origin,
      "Sec-Fetch-Site": "same-origin",
    };

    const firstOutcome = await Effect.runPromise(send(port, headers, uploadBody()));
    assert(firstOutcome.ok, "expected the chunked overflow request to receive an HTTP response");
    expect(firstOutcome.uploadedBytes).toBe(MAX_UPLOAD_BYTES);
    expect(firstOutcome.status).toBe(413);
    expect(firstOutcome.body).toBe("Payload Too Large");
    expect(firstOutcome.headers["cache-control"]).toBe("no-store");
    expect(firstOutcome.headers["set-cookie"]).toBeUndefined();
    expect(calls()).toBe(0);

    const followUpBody = Buffer.from(JSON.stringify({ idToken: "good-token" }));
    const secondOutcome = await Effect.runPromise(send(port, headers, followUpBody));
    assert(secondOutcome.ok, "expected the follow-up request to receive an HTTP response");
    expect(secondOutcome.uploadedBytes).toBe(followUpBody.byteLength);
    expect(secondOutcome.status).toBe(204);
    expect(secondOutcome.headers["set-cookie"]).toEqual(
      expect.arrayContaining([expect.stringContaining("session:alice")]),
    );
    expect(calls()).toBe(1);
  });

  it("returns 413 for a declared streaming upload that ends within the drain window", async () => {
    const { calls, port } = await startSessionServer();
    const origin = `http://127.0.0.1:${port}`;
    const headers = {
      "Content-Length": String(MAX_UPLOAD_BYTES),
      "Content-Type": "application/json",
      Origin: origin,
      "Sec-Fetch-Site": "same-origin",
    };

    const outcome = await Effect.runPromise(send(port, headers, uploadBody()));
    assert(outcome.ok, "expected the declared overflow request to receive an HTTP response");
    expect(outcome.uploadedBytes).toBe(MAX_UPLOAD_BYTES);
    expect(outcome.status).toBe(413);
    expect(outcome.body).toBe("Payload Too Large");
    expect(outcome.headers["cache-control"]).toBe("no-store");
    expect(outcome.headers["set-cookie"]).toBeUndefined();
    expect(calls()).toBe(0);
  });
});
