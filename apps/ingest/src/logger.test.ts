import { Effect, Logger, LogLevel } from "effect";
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
});
