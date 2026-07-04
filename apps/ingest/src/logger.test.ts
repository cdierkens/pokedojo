import { Cause, Effect, Logger, LogLevel } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeAppLogger } from "./logger.js";

describe("makeAppLogger", () => {
  const originalEnv = process.env.K_SERVICE;

  beforeEach(() => {
    delete process.env.K_SERVICE;
  });

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env.K_SERVICE = originalEnv;
    } else {
      delete process.env.K_SERVICE;
    }
  });

  it("uses pretty logger when K_SERVICE is not set", async () => {
    delete process.env.K_SERVICE;
    const layer = makeAppLogger();

    // Should not throw and should produce output
    const lines: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    await Effect.runPromise(
      Effect.logInfo("test message").pipe(
        Effect.provide(layer),
        Logger.withMinimumLogLevel(LogLevel.Info),
      ),
    );

    spy.mockRestore();

    // Pretty logger outputs human-readable format, not JSON
    const jsonLines = lines.filter((l) => l.startsWith("{") && l.endsWith("}\n"));
    expect(jsonLines).toHaveLength(0);
  });

  it("outputs structured JSON when K_SERVICE is set", async () => {
    process.env.K_SERVICE = "ingest-server";
    const layer = makeAppLogger();

    const lines: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    await Effect.runPromise(
      Effect.logInfo("hello structured").pipe(
        Effect.provide(layer),
        Logger.withMinimumLogLevel(LogLevel.Info),
      ),
    );

    spy.mockRestore();

    expect(lines.length).toBeGreaterThan(0);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.severity).toBe("INFO");
    expect(parsed.message).toContain("hello structured");
    expect(parsed.timestamp).toBeDefined();
  });

  it("includes annotations as top-level fields in JSON output", async () => {
    process.env.K_SERVICE = "ingest-server";
    const layer = makeAppLogger();

    const lines: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    await Effect.runPromise(
      Effect.logInfo("annotated log").pipe(
        Effect.annotateLogs({ mode: "dispatch", pipeline: "card-normalizer", runId: "abc-123" }),
        Effect.provide(layer),
        Logger.withMinimumLogLevel(LogLevel.Info),
      ),
    );

    spy.mockRestore();

    const parsed = JSON.parse(lines[0]);
    expect(parsed.pipeline).toBe("card-normalizer");
    expect(parsed.runId).toBe("abc-123");
    expect(parsed.mode).toBe("dispatch");
  });

  it("maps Effect log levels to Cloud Logging severity", async () => {
    process.env.K_SERVICE = "ingest-server";
    const layer = makeAppLogger();

    const lines: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.logWarning("warn msg");
        yield* Effect.logError("error msg");
      }).pipe(
        Effect.provide(layer),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    spy.mockRestore();

    const warning = JSON.parse(lines[0]);
    const error = JSON.parse(lines[1]);
    expect(warning.severity).toBe("WARNING");
    expect(error.severity).toBe("ERROR");
  });

  it("renders cause with structured error fields when effect fails", async () => {
    process.env.K_SERVICE = "ingest-server";
    const layer = makeAppLogger();

    const lines: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    class TestError {
      readonly _tag = "RunTrackerError";
      readonly message = "Failed to claim unit";
      readonly operation = "claimUnit";
    }

    await Effect.runPromise(
      Effect.fail(new TestError()).pipe(
        Effect.tapErrorCause((cause) =>
          Effect.logError("Work failed").pipe(
            Effect.annotateLogs({
              cause: Cause.pretty(cause),
              "error._tag": "RunTrackerError",
              "error.message": "Failed to claim unit",
              "error.operation": "claimUnit",
            }),
          )
        ),
        Effect.catchAll(() => Effect.void),
        Effect.provide(layer),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    spy.mockRestore();

    expect(lines.length).toBeGreaterThan(0);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.severity).toBe("ERROR");
    expect(parsed["error._tag"]).toBe("RunTrackerError");
    expect(parsed["error.message"]).toBe("Failed to claim unit");
    expect(parsed["error.operation"]).toBe("claimUnit");
    expect(parsed.cause).toContain("RunTrackerError");
  });

  it("renders span durations in log output", async () => {
    process.env.K_SERVICE = "ingest-server";
    const layer = makeAppLogger();

    const lines: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    await Effect.runPromise(
      Effect.logInfo("with span").pipe(
        Effect.withLogSpan("work.handler"),
        Effect.provide(layer),
        Logger.withMinimumLogLevel(LogLevel.Info),
      ),
    );

    spy.mockRestore();

    const parsed = JSON.parse(lines[0]);
    expect(parsed.spans).toBeDefined();
    expect(parsed.spans).toHaveLength(1);
    expect(parsed.spans[0].label).toBe("work.handler");
    expect(typeof parsed.spans[0].durationMs).toBe("number");
    expect(parsed.spans[0].durationMs).toBeGreaterThanOrEqual(0);
  });

  it("renders cause from fiber error channel via tapErrorCause", async () => {
    process.env.K_SERVICE = "ingest-server";
    const layer = makeAppLogger();

    const lines: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    class OpError {
      readonly _tag = "FirestoreNotFoundError";
      readonly message = "Document not found";
      readonly operation = "getRun";
    }

    // Simulate the pattern used in handlers: tapErrorCause annotates with cause details
    await Effect.runPromise(
      Effect.fail(new OpError()).pipe(
        Effect.tapErrorCause((cause) =>
          Effect.logError("Operation failed").pipe(
            Effect.annotateLogs({
              cause: Cause.pretty(cause),
              "error._tag": "FirestoreNotFoundError",
              "error.message": "Document not found",
              "error.operation": "getRun",
            }),
          )
        ),
        Effect.catchAll(() => Effect.void),
        Effect.provide(layer),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    spy.mockRestore();

    expect(lines.length).toBeGreaterThan(0);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.severity).toBe("ERROR");
    expect(parsed.cause).toContain("FirestoreNotFoundError");
    expect(parsed["error._tag"]).toBe("FirestoreNotFoundError");
    expect(parsed["error.message"]).toBe("Document not found");
    expect(parsed["error.operation"]).toBe("getRun");
  });
});
