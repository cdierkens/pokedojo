// @vitest-environment node
import type { TrackerTokenCrypto } from "@pokedojo/logic";

import { makeInMemoryTrackerTokenStore, type TrackerTokenStoreService } from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AUTH_COOKIE_NAME } from "~/lib/auth/identity.server";

/**
 * Connect route wiring: flag gate, same-origin check, identity, and the
 * Firestore store swapped for a shared in-memory store.
 */

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

let tokens: TrackerTokenStoreService;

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
  const { TrackerTokenStore } = await import("@pokedojo/logic");
  return {
    ...actual,
    TrackerTokenStoreLive: Layer.effect(TrackerTokenStore, Effect.sync(() => tokens)),
  };
});

vi.mock("~/lib/auth/identity.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/lib/auth/identity.server")>();
  const verifySession = (cookie: string) => {
    if (cookie.startsWith("user:")) {
      return Effect.succeed({ email: "user@example.com", isAnonymous: false, uid: cookie.slice("user:".length) });
    }
    if (cookie.startsWith("anon:")) {
      return Effect.succeed({ email: null, isAnonymous: true, uid: cookie.slice("anon:".length) });
    }
    if (cookie === "down") return Effect.fail(new actual.IdentityError({ message: "auth down", reason: "unavailable" }));
    return Effect.fail(new actual.IdentityError({ message: "bad", reason: "invalid" }));
  };
  return {
    ...actual,
    IdentityVerifierLive: Layer.succeed(actual.IdentityVerifier, {
      createSession: () => Effect.fail(new actual.IdentityError({ message: "unused", reason: "invalid" })),
      verifySession,
    }),
  };
});

const { action, loader, shouldRevalidate } = await import("~/routes/account_.tracker");

const request = (
  options: { readonly cookie?: string; readonly fields?: Record<string, string>; readonly host?: string; readonly site?: string } = {},
) => {
  const headers = {
    ...(options.cookie === undefined ? {} : { cookie: `${AUTH_COOKIE_NAME}=${options.cookie}` }),
    "sec-fetch-site": options.site ?? "same-origin",
  };
  const url = `${options.host ?? "http://localhost"}/account/tracker`;
  if (options.fields === undefined) return new Request(url, { headers });
  const body = new FormData();
  for (const [key, value] of Object.entries(options.fields)) body.set(key, value);
  return new Request(url, { body, headers, method: "POST" });
};

const args = (req: Request) => ({
  context: new RouterContextProvider(),
  params: {},
  pattern: "/account/tracker",
  request: req,
  url: new URL(req.url),
});

const resultOf = (response: unknown): { readonly result: unknown; readonly status: number } => {
  if (response !== null && typeof response === "object" && "data" in response && "init" in response) {
    const init = response.init;
    const status = init !== null && typeof init === "object" && "status" in init && typeof init.status === "number" ? init.status : 200;
    return { result: response.data, status };
  }
  return { result: response, status: -1 };
};

beforeEach(async () => {
  tokens = await Effect.runPromise(makeInMemoryTrackerTokenStore(CRYPTO));
});

afterEach(() => {
  vi.unstubAllEnvs();
  trackerSyncOff.value = false;
});

describe("/account/tracker", () => {
  it("lists a signed-in user's devices", async () => {
    await Effect.runPromise(tokens.mint({ label: "Gaming PC", now: Date.now(), uid: "lister" }));
    expect(await loader(args(request({ cookie: "user:lister" })))).toMatchObject({
      devices: [{ label: "Gaming PC", lastUsedAt: null }],
      signedIn: true,
    });
  });

  it("shows anonymous visitors the signed-out state", async () => {
    expect(await loader(args(request({ cookie: "anon:guest" })))).toEqual({ devices: [], maxDevices: 10, signedIn: false });
  });

  it("mints and returns the config for the request origin", async () => {
    const response = await action(args(request({ cookie: "user:minter", fields: { intent: "mint", label: "Laptop" } })));
    expect(resultOf(response)).toMatchObject({
      result: {
        config: { name: "PokeDojo", ptcglTrackerDestination: 1, url: "http://localhost/api/battle-logs" },
        httpsWarning: true,
        ok: true,
      },
      status: 200,
    });
  });

  it("refuses cross-site posts with 403", async () => {
    const response = await action(
      args(request({ cookie: "user:minter", fields: { intent: "mint", label: "Laptop" }, site: "cross-site" })),
    );
    expect(resultOf(response)).toMatchObject({ result: { ok: false, reason: "forbidden" }, status: 403 });
  });

  it("refuses anonymous posts with 401", async () => {
    const response = await action(args(request({ cookie: "anon:guest", fields: { intent: "mint", label: "Laptop" } })));
    expect(resultOf(response)).toMatchObject({ result: { ok: false, reason: "unauthenticated" }, status: 401 });
    expect(await Effect.runPromise(tokens.listForUid("guest"))).toEqual([]);
  });

  it("answers 503 unavailable when the identity verifier is down", async () => {
    const response = await action(args(request({ cookie: "down", fields: { intent: "mint", label: "Laptop" } })));
    expect(resultOf(response)).toMatchObject({ result: { ok: false, reason: "unavailable" }, status: 503 });
  });

  it("is 404 while the flag is off", async () => {
    trackerSyncOff.value = true;
    await expect(loader(args(request({ cookie: "user:x", host: "https://pokedojo.pro" })))).rejects.toMatchObject({
      status: 404,
    });
  });

  it("revalidates after 404 revoke and 409 mint failures so the device list refreshes", async () => {
    expect(shouldRevalidate()).toBe(true);
    const missing = await action(
      args(request({ cookie: "user:revoker", fields: { id: "f".repeat(64), intent: "revoke" } })),
    );
    expect(resultOf(missing)).toMatchObject({ result: { ok: false, reason: "not-found" }, status: 404 });

    await Effect.runPromise(
      Effect.forEach(Array.from({ length: 10 }, (_, i) => i), (i) =>
        tokens.mint({ label: `Device ${i}`, now: Date.now(), uid: "capped" }),
      ),
    );
    const capped = await action(args(request({ cookie: "user:capped", fields: { intent: "mint", label: "One more" } })));
    expect(resultOf(capped)).toMatchObject({ result: { ok: false, reason: "limit" }, status: 409 });
  });
});
