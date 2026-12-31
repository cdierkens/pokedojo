// @vitest-environment node
import type { ClientRequest, IncomingHttpHeaders, IncomingMessage, Server } from "node:http";

import { createReadableStreamFromReadable } from "@react-router/node";
import { Effect, Layer } from "effect";
import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { IdentityVerifier } from "./identity.server";
import { handleSessionRequest, MAX_SESSION_BODY_BYTES } from "./session-handler.server";

type ClientOutcome =
  | {
      readonly body: string;
      readonly headers: IncomingHttpHeaders;
      readonly ok: true;
      readonly status: number;
    }
  | { readonly error: string; readonly ok: false };

type DuplexRequestInit = RequestInit & { readonly duplex: "half" };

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

const send = (
  port: number,
  headers: Record<string, string>,
  writeBody: (request: ClientRequest) => void,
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
    const settle = (outcome: ClientOutcome) => {
      if (settled) return;
      settled = true;
      finish();
      request.destroy();
      resume(Effect.succeed(outcome));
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
          settle({
            body: Buffer.concat(chunks).toString("utf8"),
            headers: response.headers,
            ok: true,
            status: response.statusCode ?? 0,
          });
        });
      },
    );
    activeRequests.add(request);
    request.on("error", (error) => {
      settle({ error: error.message, ok: false });
    });
    timer = setTimeout(() => {
      settle({ error: "timeout", ok: false });
    }, 2000);
    activeTimers.add(timer);
    writeBody(request);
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

describe("session handler Node adapter", () => {
  it("returns 413 for an incomplete chunked upload and serves a fresh follow-up request", async () => {
    let calls = 0;
    const SpyVerifier = Layer.succeed(IdentityVerifier, {
      createSession: () => {
        calls += 1;
        return Effect.succeed("session:alice");
      },
      verifySession: () => Effect.succeed({ email: null, isAnonymous: false, uid: "spy" }),
    });

    server = createServer(async (req, res) => {
      const response = await Effect.runPromise(
        handleSessionRequest(buildRequest(req)).pipe(Effect.provide(SpyVerifier)),
      );
      res.statusCode = response.status;
      response.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      res.end(await response.text());
    });
    await Effect.runPromise(listen(server));
    const address = server.address();
    assert(address !== null && typeof address !== "string");
    const port = address.port;
    const origin = `http://127.0.0.1:${port}`;
    const headers = {
      "Content-Type": "application/json",
      Origin: origin,
      "Sec-Fetch-Site": "same-origin",
    };

    const firstOutcome = await Effect.runPromise(
      send(port, headers, (request) => {
        request.write('{"idToken":"');
        request.write("x".repeat(MAX_SESSION_BODY_BYTES));
      }),
    );
    assert(firstOutcome.ok, "expected the chunked overflow request to receive an HTTP response");
    expect(firstOutcome.status).toBe(413);
    expect(firstOutcome.body).toBe("Payload Too Large");
    expect(firstOutcome.headers["cache-control"]).toBe("no-store");
    expect(firstOutcome.headers["set-cookie"]).toBeUndefined();
    expect(calls).toBe(0);

    const secondOutcome = await Effect.runPromise(
      send(port, headers, (request) => {
        request.end(JSON.stringify({ idToken: "good-token" }));
      }),
    );
    assert(secondOutcome.ok, "expected the follow-up request to receive an HTTP response");
    expect(secondOutcome.status).toBe(204);
    expect(secondOutcome.headers["set-cookie"]).toEqual(
      expect.arrayContaining([expect.stringContaining("session:alice")]),
    );
    expect(calls).toBe(1);
  });
});
