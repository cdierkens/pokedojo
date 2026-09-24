/**
 * Emulator test: the real Admin SDK path. An anonymous client user's ID
 * token is exchanged for a session cookie, the cookie verifies back to the
 * same uid, and tampered / foreign cookies are rejected.
 *
 * Requires the auth emulator with FIREBASE_AUTH_EMULATOR_HOST set (see
 * scripts/with-firebase-emulators.sh). Run via `pnpm test:emulator`.
 */
import { Effect, Option } from "effect";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { beforeAll, describe, expect, it } from "vitest";

import {
  AUTH_COOKIE_NAME,
  getVerifiedIdentity,
  IdentityVerifierLive,
} from "../../app/lib/auth/identity.server";
import { handleSessionRequest } from "../../app/lib/auth/session-handler.server";

const hasEmulator = Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;

const app = initializeApp(
  { apiKey: "demo-api-key", projectId: "demo-pokedojo" },
  "auth-session-test",
);
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });

const run = <A, E>(effect: Effect.Effect<A, E, never>) => Effect.runPromise(effect);

let uid = "";
let idToken = "";

beforeAll(async () => {
  const credential = await signInAnonymously(auth);
  uid = credential.user.uid;
  idToken = await credential.user.getIdToken();
});

const exchange = (token: string) =>
  run(
    handleSessionRequest(
      new Request("http://localhost/auth/session", {
        body: JSON.stringify({ idToken: token }),
        headers: { "Content-Type": "application/json", "sec-fetch-site": "same-origin" },
        method: "POST",
      }),
    ).pipe(Effect.provide(IdentityVerifierLive)),
  );

const cookieValue = (response: Response) => {
  const header = response.headers.get("Set-Cookie") ?? "";
  const match = new RegExp(`${AUTH_COOKIE_NAME}=([^;]*)`).exec(header);
  return match?.[1] ?? "";
};

const identityFor = (cookie: string) =>
  run(
    getVerifiedIdentity(
      new Request("http://localhost/x", { headers: { cookie: `${AUTH_COOKIE_NAME}=${cookie}` } }),
    ).pipe(Effect.provide(IdentityVerifierLive)),
  );

describeEmulator("server-verified identity (emulator)", () => {
  it("exchanges an anonymous user's ID token for a cookie that verifies to the same uid", async () => {
    const response = await exchange(idToken);
    expect(response.status).toBe(204);
    const cookie = cookieValue(response);
    expect(cookie.length).toBeGreaterThan(0);

    const identity = await identityFor(cookie);
    expect(identity).toEqual(Option.some({ email: null, isAnonymous: true, uid }));
  });

  it("rejects a bogus ID token", async () => {
    const response = await exchange("not-a-real-token");
    expect(response.status).toBe(401);
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });

  it("never yields a uid for a tampered cookie", async () => {
    const good = cookieValue(await exchange(idToken));
    const [header, payload, signature] = good.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), sub: "someone-else", user_id: "someone-else" }),
    ).toString("base64url");
    expect(await identityFor(`${header}.${tamperedPayload}.${signature}`)).toEqual(Option.none());
    expect(await identityFor("garbage")).toEqual(Option.none());
  });
});
