// @vitest-environment node
import { Effect, Layer, Option } from "effect";
import { afterEach, describe, expect, it } from "vitest";

import {
  AUTH_COOKIE_NAME,
  clearAuthCookie,
  getVerifiedEmailEffect,
  getVerifiedIdentity,
  getVerifiedIdentityStrict,
  IdentityError,
  IdentityVerifier,
  readAuthCookie,
  serializeAuthCookie,
} from "./identity.server";
import { handleSessionRequest, MAX_SESSION_BODY_BYTES } from "./session-handler.server";

const originalNodeEnv = process.env.NODE_ENV;
afterEach(() => {
  process.env.NODE_ENV = originalNodeEnv;
});

const failWith = (reason: IdentityError["reason"]) =>
  Effect.fail(new IdentityError({ message: reason, reason }));

// Session cookie value encodes the outcome so tests can steer the verifier.
// `session:<uid>` has no email; `session:<uid>:<email>` carries one.
const FakeVerifier = Layer.succeed(IdentityVerifier, {
  createSession: (idToken) =>
    idToken === "good-token"
      ? Effect.succeed("session:alice")
      : idToken === "down-token"
        ? failWith("unavailable")
        : failWith("invalid"),
  verifySession: (cookie) => {
    if (!cookie.startsWith("session:")) {
      return cookie === "expired"
        ? failWith("expired")
        : cookie === "down"
          ? failWith("unavailable")
          : failWith("invalid");
    }
    const anon = cookie.endsWith(":anon");
    const body = cookie.slice("session:".length).replace(/:anon$/, "");
    const [uid, email] = body.split(":");
    return Effect.succeed({
      email: anon || email === undefined ? null : email,
      isAnonymous: anon,
      uid,
    });
  },
});

const run = <A>(effect: Effect.Effect<A, never, IdentityVerifier>) =>
  Effect.runPromise(effect.pipe(Effect.provide(FakeVerifier)));

const withCookie = (value: null | string) =>
  new Request("http://localhost/x", {
    headers: value === null ? {} : { cookie: `other=1; ${AUTH_COOKIE_NAME}=${value}; more=2` },
  });

describe("auth cookie helpers", () => {
  it("reads the auth cookie out of a multi-cookie header", () => {
    expect(readAuthCookie(withCookie("abc"))).toEqual(Option.some("abc"));
    expect(readAuthCookie(withCookie(null))).toEqual(Option.none());
  });

  it("serializes an httpOnly, SameSite cookie that is Secure only in production", () => {
    process.env.NODE_ENV = "development";
    const dev = serializeAuthCookie("v");
    expect(dev).toContain(`${AUTH_COOKIE_NAME}=v`);
    expect(dev).toContain("HttpOnly");
    expect(dev).toContain("SameSite=Lax");
    expect(dev).toContain("Path=/");
    expect(dev).not.toContain("Secure");

    process.env.NODE_ENV = "production";
    expect(serializeAuthCookie("v")).toContain("; Secure");
  });

  it("clears with Max-Age=0", () => {
    expect(clearAuthCookie()).toContain(`${AUTH_COOKIE_NAME}=;`);
    expect(clearAuthCookie()).toContain("Max-Age=0");
    expect(clearAuthCookie()).toContain("HttpOnly");
  });
});

describe("getVerifiedIdentity", () => {
  it("returns the identity for a valid cookie", async () => {
    expect(await run(getVerifiedIdentity(withCookie("session:alice:alice@dierkens.dev")))).toEqual(
      Option.some({ email: "alice@dierkens.dev", isAnonymous: false, uid: "alice" }),
    );
    expect(await run(getVerifiedIdentity(withCookie("session:guest:anon")))).toEqual(
      Option.some({ email: null, isAnonymous: true, uid: "guest" }),
    );
  });

  it.each([
    ["absent", null],
    ["tampered", "garbage"],
    ["expired", "expired"],
    ["verifier unavailable", "down"],
  ])("yields none when the cookie is %s", async (_label, value) => {
    expect(await run(getVerifiedIdentity(withCookie(value)))).toEqual(Option.none());
  });
});

describe("getVerifiedIdentityStrict", () => {
  it("yields none for absent, tampered and expired cookies", async () => {
    for (const value of [null, "garbage", "expired"]) {
      expect(await run(getVerifiedIdentityStrict(withCookie(value)).pipe(Effect.orDie))).toEqual(Option.none());
    }
  });

  it("fails when the verifier is unavailable", async () => {
    const exit = await run(Effect.exit(getVerifiedIdentityStrict(withCookie("down"))));
    expect(exit._tag).toBe("Failure");
  });
});

describe("getVerifiedEmailEffect", () => {
  it("returns the verified email for a cookie that carries one", async () => {
    expect(await run(getVerifiedEmailEffect(withCookie("session:alice:alice@dierkens.dev")))).toBe("alice@dierkens.dev");
  });

  it("returns null for a cookie with no email or an anonymous user", async () => {
    expect(await run(getVerifiedEmailEffect(withCookie("session:alice")))).toBeNull();
    expect(await run(getVerifiedEmailEffect(withCookie("session:guest:anon")))).toBeNull();
  });

  it("returns null for absent, tampered and expired cookies", async () => {
    expect(await run(getVerifiedEmailEffect(withCookie(null)))).toBeNull();
    expect(await run(getVerifiedEmailEffect(withCookie("garbage")))).toBeNull();
    expect(await run(getVerifiedEmailEffect(withCookie("expired")))).toBeNull();
  });
});

describe("handleSessionRequest", () => {
  const sameOrigin = { origin: "http://localhost", "sec-fetch-site": "same-origin" };
  const post = (body: BodyInit | null, headers: Record<string, string> = {}) =>
    new Request("http://localhost/auth/session", {
      body,
      headers: { "Content-Type": "application/json", ...sameOrigin, ...headers },
      method: "POST",
    });
  const del = (headers: Record<string, string> = sameOrigin) =>
    new Request("http://localhost/auth/session", { headers, method: "DELETE" });

  const runWithVerifierSpy = async <A>(
    effect: Effect.Effect<A, never, IdentityVerifier>,
  ): Promise<{ readonly calls: number; readonly result: A }> => {
    let calls = 0;
    const SpyVerifier = Layer.succeed(IdentityVerifier, {
      createSession: () => {
        calls += 1;
        return Effect.succeed("session:alice");
      },
      verifySession: () => Effect.succeed({ email: null, isAnonymous: false, uid: "spy" }),
    });
    const result = await Effect.runPromise(effect.pipe(Effect.provide(SpyVerifier)));
    return { calls, result };
  };

  it("sets the session cookie for a valid ID token", async () => {
    process.env.NODE_ENV = "development";
    const response = await run(handleSessionRequest(post(JSON.stringify({ idToken: "good-token" }))));
    expect(response.status).toBe(204);
    const cookie = response.headers.get("Set-Cookie") ?? "";
    expect(cookie).toContain(`${AUTH_COOKIE_NAME}=session:alice`);
    expect(cookie).toContain("HttpOnly");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects a declared oversized body with 413 and never calls the verifier", async () => {
    const { calls, result: response } = await runWithVerifierSpy(
      handleSessionRequest(
        post(JSON.stringify({ idToken: "good-token" }), {
          "content-length": String(MAX_SESSION_BODY_BYTES + 1),
        }),
      ),
    );
    expect(response.status).toBe(413);
    expect(await response.text()).toBe("Payload Too Large");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect(calls).toBe(0);
  });

  it("rejects a chunked oversized body with 413 and never calls the verifier", async () => {
    const body = new Blob([JSON.stringify({ idToken: "x".repeat(MAX_SESSION_BODY_BYTES + 1) })]);
    const { calls, result: response } = await runWithVerifierSpy(handleSessionRequest(post(body)));
    expect(response.status).toBe(413);
    expect(await response.text()).toBe("Payload Too Large");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect(calls).toBe(0);
  });

  it("returns 400 and never calls the verifier when the body is absent", async () => {
    const { calls, result: response } = await runWithVerifierSpy(handleSessionRequest(post(null)));
    expect(response.status).toBe(400);
    expect(await response.text()).toBe("Malformed JSON body");
    expect(calls).toBe(0);
  });

  it("locks the session body cap at 16 KiB", () => {
    expect(MAX_SESSION_BODY_BYTES).toBe(16 * 1024);
  });

  it("accepts a valid body at the exact 16 KiB limit", async () => {
    const raw = JSON.stringify({ idToken: "x".repeat(MAX_SESSION_BODY_BYTES - 14) });
    expect(new TextEncoder().encode(raw).byteLength).toBe(MAX_SESSION_BODY_BYTES);
    for (const request of [post(raw), post(raw, { "content-length": String(MAX_SESSION_BODY_BYTES) })]) {
      const { calls, result: response } = await runWithVerifierSpy(handleSessionRequest(request));
      expect(response.status).toBe(204);
      expect(response.headers.get("Set-Cookie")).toContain("session:alice");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(calls).toBe(1);
    }
  });

  it("rejects an invalid ID token with 401 and no cookie", async () => {
    const response = await run(handleSessionRequest(post(JSON.stringify({ idToken: "bad-token" }))));
    expect(response.status).toBe(401);
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });

  it("returns 503 when the verifier is unavailable", async () => {
    const response = await run(handleSessionRequest(post(JSON.stringify({ idToken: "down-token" }))));
    expect(response.status).toBe(503);
  });

  it("returns 400 for malformed or schema-invalid bodies", async () => {
    const malformed = await runWithVerifierSpy(handleSessionRequest(post("{not json")));
    expect(malformed.result.status).toBe(400);
    expect(await malformed.result.text()).toBe("Malformed JSON body");
    expect(malformed.calls).toBe(0);
    for (const payload of [{ idToken: "" }, { token: "x" }]) {
      const invalid = await runWithVerifierSpy(handleSessionRequest(post(JSON.stringify(payload))));
      expect(invalid.result.status).toBe(400);
      expect(await invalid.result.text()).toBe("Expected { idToken }");
      expect(invalid.calls).toBe(0);
    }
  });

  it("refuses cross-site POST and DELETE without touching the cookie", async () => {
    const good = JSON.stringify({ idToken: "good-token" });
    const crossSite = await run(
      handleSessionRequest(post(good, { origin: "https://evil.example", "sec-fetch-site": "cross-site" })),
    );
    expect(crossSite.status).toBe(403);
    expect(crossSite.headers.get("Set-Cookie")).toBeNull();

    const foreignOrigin = new Request("http://localhost/auth/session", {
      body: good,
      headers: { "Content-Type": "application/json", origin: "https://evil.example" },
      method: "POST",
    });
    expect((await run(handleSessionRequest(foreignOrigin))).status).toBe(403);

    const noProvenance = new Request("http://localhost/auth/session", {
      body: good,
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    expect((await run(handleSessionRequest(noProvenance))).status).toBe(403);

    const logoutCsrf = await run(handleSessionRequest(del({ "sec-fetch-site": "cross-site" })));
    expect(logoutCsrf.status).toBe(403);
    expect(logoutCsrf.headers.get("Set-Cookie")).toBeNull();
  });

  it("accepts Origin-only provenance when it matches the host", async () => {
    const originOnly = new Request("http://localhost/auth/session", {
      body: JSON.stringify({ idToken: "good-token" }),
      headers: { "Content-Type": "application/json", origin: "http://localhost" },
      method: "POST",
    });
    expect((await run(handleSessionRequest(originOnly))).status).toBe(204);
  });

  it("refuses non-JSON content types (simple-request CSRF vector)", async () => {
    const response = await run(
      handleSessionRequest(post(JSON.stringify({ idToken: "good-token" }), { "Content-Type": "text/plain" })),
    );
    expect(response.status).toBe(415);
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });

  it("clears the cookie on DELETE", async () => {
    const response = await run(handleSessionRequest(del()));
    expect(response.status).toBe(204);
    expect(response.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });

  it("rejects other methods with 405", async () => {
    const response = await run(
      handleSessionRequest(new Request("http://localhost/auth/session", { headers: sameOrigin, method: "PUT" })),
    );
    expect(response.status).toBe(405);
  });
});
