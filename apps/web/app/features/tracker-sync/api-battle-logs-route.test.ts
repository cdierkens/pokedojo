// @vitest-environment node
import type { TrackerTokenCrypto } from "@pokedojo/logic";

import { hashTrackerToken } from "@pokedojo/db";
import {
  makeInMemorySyncedLogStore,
  makeInMemoryTrackerTokenStore,
  type SyncedLogStoreService,
  TrackerTokenError,
  type TrackerTokenStoreService,
} from "@pokedojo/logic";
import { Effect } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EnvelopeError } from "~/features/tracker-sync/envelope";
import { rejectionLogLine } from "~/features/tracker-sync/rejection-log-line.server";

/**
 * Route wiring: flag gate, method guard, real program with in-memory stores
 * swapped in for the Firestore layers.
 */

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

let tokens: TrackerTokenStoreService;
let logs: SyncedLogStoreService;

const trackerSyncOff = vi.hoisted(() => ({ value: false }));

vi.mock("~/lib/feature-flags.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/lib/feature-flags.server")>();
  const off = (flag: string) => trackerSyncOff.value && flag === "tracker-sync";
  return {
    ...actual,
    isEnabled: (flag: Parameters<typeof actual.isEnabled>[0], request?: Request) =>
      off(flag) ? Promise.resolve(false) : actual.isEnabled(flag, request),
    requireFlag: (flag: Parameters<typeof actual.requireFlag>[0], request: Request) =>
      off(flag) ? Promise.reject(new Response("Not Found", { status: 404 })) : actual.requireFlag(flag, request),
  };
});

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Effect, Layer } = await import("effect");
  const { SyncedLogStore, TrackerTokenStore } = await import("@pokedojo/logic");
  return {
    ...actual,
    ArchetypeProfileQueriesLayer: Layer.succeed(actual.ArchetypeProfileQueries, {
      listAll: () => Effect.succeed([]),
    }),
    SyncedLogStoreLive: () => Layer.succeed(SyncedLogStore, logs),
    TrackerTokenStoreLive: Layer.effect(TrackerTokenStore, Effect.sync(() => tokens)),
  };
});

const { action, loader } = await import("~/routes/api.battle-logs");

const LOG = readFileSync(
  new URL("../../../../../packages/logic/src/game-log/__tests__/fixtures/slowking-vs-greninja.log", import.meta.url),
  "utf8",
);

const args = (request: Request) => ({
  context: new RouterContextProvider(),
  params: {},
  pattern: "/api/battle-logs",
  request,
  url: new URL(request.url),
});

const envelope = JSON.stringify({ appVersion: "1.4.0", log: LOG, savedAt: "2026-10-12T14:00:00Z", schemaVersion: 1 });

beforeEach(async () => {
  tokens = await Effect.runPromise(makeInMemoryTrackerTokenStore(CRYPTO));
  logs = await Effect.runPromise(makeInMemorySyncedLogStore(() => Effect.void));
});

afterEach(() => {
  vi.unstubAllEnvs();
  trackerSyncOff.value = false;
});

describe("/api/battle-logs", () => {
  it("answers GET with 405", async () => {
    const response = await loader(args(new Request("http://localhost/api/battle-logs")));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });

  it("answers PUT with 405", async () => {
    const response = await action(args(new Request("http://localhost/api/battle-logs", { body: envelope, method: "PUT" })));
    expect(response.status).toBe(405);
  });

  it("is 404 while the flag is off", async () => {
    trackerSyncOff.value = true;
    const request = new Request("https://pokedojo.pro/api/battle-logs", { body: envelope, method: "POST" });
    await expect(action(args(request))).rejects.toMatchObject({ status: 404 });
  });

  it("stores a posted log with 201, then answers 200, and 401 without a token", async () => {
    const { token } = await Effect.runPromise(tokens.mint({ label: "PC", now: Date.now(), uid: "alice" }));
    const post = (authorization: null | string) =>
      new Request("http://localhost/api/battle-logs", {
        body: envelope,
        headers: { "content-type": "application/json", ...(authorization === null ? {} : { authorization }) },
        method: "POST",
      });

    const first = await action(args(post(`Bearer ${token}`)));
    expect(first.status).toBe(201);
    const body: unknown = await first.json();
    expect(body).toMatchObject({ status: "pending" });
    expect(await Effect.runPromise(logs.countPending)).toBe(1);

    expect((await action(args(post(`Bearer ${token}`)))).status).toBe(200);

    const anonymous = await action(args(post(null)));
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toEqual({ error: "TrackerTokenError", reason: "missing" });
  });
});

describe("rejectionLogLine", () => {
  it("logs status, reason and tokenId without the bearer token", () => {
    const token = `pdj_${"a".repeat(43)}`;
    const request = new Request("http://localhost/api/battle-logs", {
      headers: { authorization: `Bearer ${token}` },
    });
    const line = rejectionLogLine(request, new EnvelopeError({ message: "bad", reason: "not-json" }));
    expect(line).toContain("status=422");
    expect(line).toContain("reason=not-json");
    expect(line).toContain(`tokenId=${hashTrackerToken(token)}`);
    expect(line).not.toContain(token);
  });

  it("logs none for a missing token", () => {
    const line = rejectionLogLine(
      new Request("http://localhost/api/battle-logs"),
      new TrackerTokenError({ reason: "missing" }),
    );
    expect(line).toContain("status=401");
    expect(line).toContain("reason=missing");
    expect(line).toContain("tokenId=none");
  });
});
