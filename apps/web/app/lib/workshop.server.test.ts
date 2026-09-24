import { InMemoryWorkspaceStoreLayer, WorkspaceStore } from "@pokedojo/logic";
import { Data, Effect, Layer, Schema } from "effect";
import { describe, expect, it, vi } from "vitest";

import { AUTH_COOKIE_NAME, IdentityError, IdentityVerifier } from "./auth/identity.server";
import { decodeForm, failure, loadWorkspaceEffect, MAX_MUTATION_BODY_BYTES, mutateWorkspaceEffect } from "./workshop.server";

const FakeVerifier = Layer.succeed(IdentityVerifier, {
  createSession: () => Effect.fail(new IdentityError({ message: "unused", reason: "invalid" })),
  verifySession: (cookie) =>
    cookie === "down"
      ? Effect.fail(new IdentityError({ message: "down", reason: "unavailable" }))
      : cookie.startsWith("session:")
        ? Effect.succeed({ email: null, isAnonymous: false, uid: cookie.slice("session:".length) })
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

describe("mutateWorkspaceEffect", () => {
  const post = (cookie: null | string, headers: Record<string, string> = { "sec-fetch-site": "same-origin" }) =>
    new Request("http://localhost/toolbelt/workshop", {
      headers: cookie === null ? headers : { ...headers, cookie: `${AUTH_COOKIE_NAME}=${cookie}` },
      method: "POST",
    });
  const noop = () => undefined;

  it("refuses cross-site requests before touching identity or the store", async () => {
    const storeFor = vi.fn(() => InMemoryWorkspaceStoreLayer);
    const result = await Effect.runPromise(
      mutateWorkspaceEffect(post("session:alice", { origin: "https://evil.example" }), whoami, storeFor, noop).pipe(
        Effect.provide(FakeVerifier),
      ),
    );
    expect(result).toMatchObject({ ok: false, reason: "forbidden", status: 403 });
    expect(storeFor).not.toHaveBeenCalled();
  });

  it("reports unauthenticated instead of writing when there is no session", async () => {
    const storeFor = vi.fn(() => InMemoryWorkspaceStoreLayer);
    const result = await Effect.runPromise(
      mutateWorkspaceEffect(post(null), whoami, storeFor, noop).pipe(Effect.provide(FakeVerifier)),
    );
    expect(result).toMatchObject({ ok: false, reason: "unauthenticated", status: 401 });
    expect(storeFor).not.toHaveBeenCalled();
  });

  it("runs the program against the verified uid's store", async () => {
    const storeFor = vi.fn(() => InMemoryWorkspaceStoreLayer);
    const result = await Effect.runPromise(
      mutateWorkspaceEffect(post("session:alice"), whoami, storeFor, noop).pipe(Effect.provide(FakeVerifier)),
    );
    expect(result).toEqual({ ok: true, value: "store-read" });
    expect(storeFor).toHaveBeenCalledWith("alice");
  });

  it("turns handled program failures into inline results and propagates the rest", async () => {
    class Handled extends Data.TaggedError("Handled") {}
    class Unhandled extends Data.TaggedError("Unhandled") {}
    const onError = (error: Handled | Unhandled) =>
      error._tag === "Handled" ? failure("not-found", "gone") : undefined;

    const handled = await Effect.runPromise(
      mutateWorkspaceEffect(post("session:alice"), Effect.fail(new Handled()), () => InMemoryWorkspaceStoreLayer, onError).pipe(
        Effect.provide(FakeVerifier),
      ),
    );
    expect(handled).toMatchObject({ error: "gone", ok: false, reason: "not-found", status: 404 });

    const exit = await Effect.runPromise(
      Effect.exit(
        mutateWorkspaceEffect(post("session:alice"), Effect.fail(new Unhandled()), () => InMemoryWorkspaceStoreLayer, onError).pipe(
          Effect.provide(FakeVerifier),
        ),
      ),
    );
    expect(exit._tag).toBe("Failure");
  });

  it("rejects an oversized body before reading identity", async () => {
    const storeFor = vi.fn(() => InMemoryWorkspaceStoreLayer);
    const result = await Effect.runPromise(
      mutateWorkspaceEffect(
        post("session:alice", { "content-length": String(MAX_MUTATION_BODY_BYTES + 1), "sec-fetch-site": "same-origin" }),
        whoami,
        storeFor,
        noop,
      ).pipe(Effect.provide(FakeVerifier)),
    );
    expect(result).toMatchObject({ ok: false, reason: "too-large", status: 413 });
    expect(storeFor).not.toHaveBeenCalled();
  });

  it("fails rather than reporting unauthenticated when the verifier is unavailable", async () => {
    const exit = await Effect.runPromise(
      Effect.exit(
        mutateWorkspaceEffect(post("down"), whoami, () => InMemoryWorkspaceStoreLayer, noop).pipe(Effect.provide(FakeVerifier)),
      ),
    );
    expect(exit._tag).toBe("Failure");
  });
});

describe("decodeForm", () => {
  const schema = Schema.Struct({ intent: Schema.Literal("x"), name: Schema.NonEmptyString });

  it("decodes form fields", async () => {
    const form = new FormData();
    form.set("intent", "x");
    form.set("name", "n");
    expect(await Effect.runPromise(decodeForm(form, schema))).toEqual({ intent: "x", name: "n" });
  });

  it("fails with InvalidFormError on a schema mismatch", async () => {
    const form = new FormData();
    form.set("intent", "y");
    const exit = await Effect.runPromise(Effect.exit(decodeForm(form, schema)));
    expect(exit._tag === "Failure" && exit.cause._tag === "Fail" ? exit.cause.error._tag : null).toBe("InvalidFormError");
  });
});
