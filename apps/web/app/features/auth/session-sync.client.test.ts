import type { User } from "firebase/auth";

import { Effect, Either } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import { clearSessionCookie, syncSessionCookie } from "./session-sync.client";

function makeUser(): User {
  // Object.create(null) is `any`: a structural stand-in without a type assertion.
  return Object.assign(Object.create(null), { getIdToken: () => Promise.resolve("token"), uid: "u1" });
}

const stubFetch = (response: Response) => {
  const fetchMock = vi.fn(() => Promise.resolve(response));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("session-sync", () => {
  it("drains the body of a rejected exchange so the request completes", async () => {
    const response = new Response("Invalid or expired ID token", { status: 401 });
    stubFetch(response);

    const result = await Effect.runPromise(Effect.either(syncSessionCookie(makeUser())));

    expect(Either.isLeft(result)).toBe(true);
    expect(response.bodyUsed).toBe(true);
  });

  it("drains the body of a rejected clear", async () => {
    const response = new Response("Cross-site request refused", { status: 403 });
    stubFetch(response);

    const result = await Effect.runPromise(Effect.either(clearSessionCookie()));

    expect(Either.isLeft(result)).toBe(true);
    expect(response.bodyUsed).toBe(true);
  });

  it("succeeds on 204", async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }));

    await Effect.runPromise(clearSessionCookie());

    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
