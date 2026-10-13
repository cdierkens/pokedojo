import { SyncedLogStoreError } from "@pokedojo/logic";
import { Cause, Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runAction, runLoader } from "./run-effect.js";

class TestDbError {
  readonly _tag = "TestDbError" as const;

  constructor(readonly cause: string) {}
}

class TestNotFound {
  readonly _tag = "TestNotFound" as const;

  constructor(readonly id: string) {}
}

describe("runLoader", () => {
  const consoleErrorSpy = vi.spyOn(globalThis.console, "error").mockImplementation(() => undefined);

  beforeEach(() => {
    consoleErrorSpy.mockClear();
  });

  afterEach(() => {
    consoleErrorSpy.mockReset();
  });

  it("returns the success value", async () => {
    const value = await runLoader(Effect.succeed("ok"));

    expect(value).toBe("ok");
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("throws a mapped Response for typed errors", async () => {
    const effect = Effect.fail(new TestNotFound("123"));
    const thrown = await runLoader(effect, { errorMap: { TestNotFound: 404 } }).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Response);
    if (!(thrown instanceof Response)) {
      expect.fail("expected a Response");
    }
    expect(thrown.status).toBe(404);
    await expect(thrown.text()).resolves.toBe("TestNotFound");
    expect(consoleErrorSpy).toHaveBeenCalledWith("[runLoader] TestNotFound:", expect.objectContaining({ id: "123" }));
  });

  it("defaults typed errors to 500 when no mapping is provided", async () => {
    const effect = Effect.fail(new TestDbError("timeout"));
    const thrown = await runLoader(effect).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Response);
    if (!(thrown instanceof Response)) {
      expect.fail("expected a Response");
    }
    expect(thrown.status).toBe(500);
    await expect(thrown.text()).resolves.toBe("TestDbError");
    expect(consoleErrorSpy).toHaveBeenCalledWith("[runLoader] TestDbError:", expect.objectContaining({ cause: "timeout" }));
  });

  it("throws a generic 500 Response for defects and logs the pretty cause", async () => {
    const defect = "boom";
    const effect = Effect.die(defect);
    const thrown = await runLoader(effect).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Response);
    if (!(thrown instanceof Response)) {
      expect.fail("expected a Response");
    }
    expect(thrown.status).toBe(500);
    await expect(thrown.text()).resolves.toBe("Internal Server Error");
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "[runLoader] Unexpected failure:",
      Cause.pretty(Cause.die(defect)),
    );
  });

  it("exports runAction as an alias", async () => {
    const value = await runAction(Effect.succeed("action-ok"));

    expect(value).toBe("action-ok");
  });

  describe("BASE_ERROR_MAP", () => {
    it("maps SyncedLogStoreError to 503 without explicit errorMap", async () => {
      const thrown = await runLoader(Effect.fail(new SyncedLogStoreError({ message: "down" }))).catch((error: unknown) => error);
      expect(thrown instanceof Response ? thrown.status : null).toBe(503);
    });

    it("maps FirestoreConnectionError to 503 without explicit errorMap", async () => {
      class FirestoreConnectionError {
        readonly _tag = "FirestoreConnectionError" as const;
        constructor(readonly operation: string, readonly cause: Error) {}
      }

      const effect = Effect.fail(new FirestoreConnectionError("list", new Error("ECONNREFUSED")));
      const thrown = await runLoader(effect).catch((error: unknown) => error);

      expect(thrown).toBeInstanceOf(Response);
      if (!(thrown instanceof Response)) {
        expect.fail("expected a Response");
      }
      expect(thrown.status).toBe(503);
    });

    it("maps FirestorePermissionError to 403 without explicit errorMap", async () => {
      class FirestorePermissionError {
        readonly _tag = "FirestorePermissionError" as const;
        constructor(readonly operation: string, readonly cause: Error) {}
      }

      const effect = Effect.fail(new FirestorePermissionError("write", new Error("PERMISSION_DENIED")));
      const thrown = await runLoader(effect).catch((error: unknown) => error);

      expect(thrown).toBeInstanceOf(Response);
      if (!(thrown instanceof Response)) {
        expect.fail("expected a Response");
      }
      expect(thrown.status).toBe(403);
    });

    it("maps FirestoreUnknownError to 500 without explicit errorMap", async () => {
      class FirestoreUnknownError {
        readonly _tag = "FirestoreUnknownError" as const;
        constructor(readonly operation: string, readonly cause: Error) {}
      }

      const effect = Effect.fail(new FirestoreUnknownError("get", new Error("???")));
      const thrown = await runLoader(effect).catch((error: unknown) => error);

      expect(thrown).toBeInstanceOf(Response);
      if (!(thrown instanceof Response)) {
        expect.fail("expected a Response");
      }
      expect(thrown.status).toBe(500);
      await expect(thrown.text()).resolves.toBe("FirestoreUnknownError");
    });

    it("route-specific errorMap overrides base map", async () => {
      class FirestoreConnectionError {
        readonly _tag = "FirestoreConnectionError" as const;
        constructor(readonly operation: string, readonly cause: Error) {}
      }

      const effect = Effect.fail(new FirestoreConnectionError("list", new Error("timeout")));
      // Route says 502 instead of the base 503
      const thrown = await runLoader(effect, { errorMap: { FirestoreConnectionError: 502 } }).catch((error: unknown) => error);

      expect(thrown).toBeInstanceOf(Response);
      if (!(thrown instanceof Response)) {
        expect.fail("expected a Response");
      }
      expect(thrown.status).toBe(502);
    });
  });
});
