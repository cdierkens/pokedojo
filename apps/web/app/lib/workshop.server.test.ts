import { InMemoryWorkspaceStoreLayer, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { describe, expect, it, vi } from "vitest";

import { AUTH_COOKIE_NAME, IdentityError, IdentityVerifier } from "./auth/identity.server";
import { loadWorkspaceEffect } from "./workshop.server";

const FakeVerifier = Layer.succeed(IdentityVerifier, {
  createSession: () => Effect.fail(new IdentityError({ message: "unused", reason: "invalid" })),
  verifySession: (cookie) =>
    cookie === "down"
      ? Effect.fail(new IdentityError({ message: "down", reason: "unavailable" }))
      : cookie.startsWith("session:")
        ? Effect.succeed({ isAnonymous: false, uid: cookie.slice("session:".length) })
        : Effect.fail(new IdentityError({ message: "bad", reason: "invalid" })),
});

const withCookie = (value: null | string) =>
  new Request("http://localhost/toolbelt/workshop", {
    headers: value === null ? {} : { cookie: `${AUTH_COOKIE_NAME}=${value}` },
  });

const whoami = Effect.gen(function* () {
  yield* WorkspaceStore;
  return "store-read";
});

describe("loadWorkspaceEffect", () => {
  it("returns guest data and no uid without touching the store when there is no session", async () => {
    const storeFor = vi.fn(() => InMemoryWorkspaceStoreLayer);
    const result = await Effect.runPromise(
      loadWorkspaceEffect(withCookie(null), whoami, "guest", storeFor).pipe(Effect.provide(FakeVerifier)),
    );
    expect(result).toEqual({ data: "guest", sessionUid: null });
    expect(storeFor).not.toHaveBeenCalled();
  });

  it("treats an invalid cookie as no session", async () => {
    const result = await Effect.runPromise(
      loadWorkspaceEffect(withCookie("garbage"), whoami, "guest", () => InMemoryWorkspaceStoreLayer).pipe(
        Effect.provide(FakeVerifier),
      ),
    );
    expect(result.sessionUid).toBeNull();
  });

  it("runs the program against the store built for the verified uid", async () => {
    const storeFor = vi.fn(() => InMemoryWorkspaceStoreLayer);
    const result = await Effect.runPromise(
      loadWorkspaceEffect(withCookie("session:alice"), whoami, "guest", storeFor).pipe(
        Effect.provide(FakeVerifier),
      ),
    );
    expect(result).toEqual({ data: "store-read", sessionUid: "alice" });
    expect(storeFor).toHaveBeenCalledWith("alice");
  });

  it("fails instead of serving guest data when the verifier is unavailable", async () => {
    const exit = await Effect.runPromise(
      Effect.exit(
        loadWorkspaceEffect(withCookie("down"), whoami, "guest", () => InMemoryWorkspaceStoreLayer).pipe(
          Effect.provide(FakeVerifier),
        ),
      ),
    );
    expect(exit._tag).toBe("Failure");
  });
});
