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
    const thrown = await runLoader(effect, { TestNotFound: 404 }).catch((error: unknown) => error);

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
});
