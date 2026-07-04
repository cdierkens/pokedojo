import { HttpApp, HttpRouter } from "@effect/platform";
import { RunTrackerError } from "@pokedojo/ingest-framework";
import { Effect, HashMap, Layer, Logger, LogLevel } from "effect";
import { describe, expect, it } from "vitest";

import { WorkOrchestrator } from "../../orchestration/index.js";
import { workHandler } from "../work.js";

/**
 * Integration test for work handler observability.
 * Verifies that error logs include full context (source, runId, unitId, error fields)
 * when a work unit fails.
 */
describe("work handler observability", () => {
  it("error logs include source, runId, unitId, and typed error fields on failure", async () => {
    // Capture structured log output
    const logEntries: { annotations: Record<string, unknown>; message: string }[] = [];
    const testLogger = Logger.make(({ annotations, message }) => {
      const anns: Record<string, unknown> = {};
      for (const [k, v] of HashMap.toEntries(annotations)) {
        anns[k] = v;
      }
      logEntries.push({
        annotations: anns,
        message: String(message),
      });
    });

    // Mock WorkOrchestrator that always fails with a RunTrackerError
    const MockWorkOrchestrator = Layer.succeed(
      WorkOrchestrator,
      {
        work: () =>
          Effect.fail(
            new RunTrackerError({
              message: "Run not found in Firestore",
              operation: "claimUnit",
            })
          ),
      }
    );

    // Build a minimal router with just the work handler
    const testRouter = HttpRouter.empty.pipe(
      HttpRouter.post("/work", workHandler),
    );

    // Create a web handler from the router with our test layers
    const handler = HttpApp.toWebHandler(
      testRouter.pipe(
        Effect.provide(MockWorkOrchestrator),
        Effect.provide(Logger.replace(Logger.defaultLogger, testLogger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    // Send a valid work request that will trigger the RunTrackerError
    const response = await handler(
      new Request("http://localhost/work", {
        body: JSON.stringify({
          runId: "tcgdex-1783049800019",
          source: "tcgdex",
          unit: { id: "set:me03", metadata: {} },
        }),
        headers: {
          "Content-Type": "application/json",
          "X-CloudTasks-TaskRetryCount": "1",
        },
        method: "POST",
      })
    );

    // Verify HTTP response
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.tag).toBe("RunTrackerError");

    // Find the error log entry
    const errorLog = logEntries.find((e) => e.message === "Work failed");
    expect(errorLog).toBeDefined();

    // Verify ALL required context fields are present
    const { annotations } = errorLog!;
    expect(annotations.source).toBe("tcgdex");
    expect(annotations.runId).toBe("tcgdex-1783049800019");
    expect(annotations.unitId).toBe("set:me03");
    expect(annotations.mode).toBe("work");
    expect(annotations.retryCount).toBe(1);
    expect(annotations["error._tag"]).toBe("RunTrackerError");
    expect(annotations["error.message"]).toBe("Run not found in Firestore");
    expect(annotations["error.operation"]).toBe("claimUnit");
  });

  it("success logs include source, runId, unitId, and status", async () => {
    const logEntries: { annotations: Record<string, unknown>; message: string }[] = [];
    const testLogger = Logger.make(({ annotations, message }) => {
      const anns: Record<string, unknown> = {};
      for (const [k, v] of HashMap.toEntries(annotations)) {
        anns[k] = v;
      }
      logEntries.push({
        annotations: anns,
        message: String(message),
      });
    });

    const MockWorkOrchestrator = Layer.succeed(
      WorkOrchestrator,
      {
        work: () =>
          Effect.succeed({
            rowsWritten: 3,
            status: "succeeded" as const,
            unitId: "set:me03",
          }),
      }
    );

    const testRouter = HttpRouter.empty.pipe(
      HttpRouter.post("/work", workHandler),
    );

    const handler = HttpApp.toWebHandler(
      testRouter.pipe(
        Effect.provide(MockWorkOrchestrator),
        Effect.provide(Logger.replace(Logger.defaultLogger, testLogger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    const response = await handler(
      new Request("http://localhost/work", {
        body: JSON.stringify({
          runId: "tcgdex-123",
          source: "tcgdex",
          unit: { id: "set:me03", metadata: {} },
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );

    expect(response.status).toBe(200);

    const successLog = logEntries.find((e) => e.message === "Work complete");
    expect(successLog).toBeDefined();

    const { annotations } = successLog!;
    expect(annotations.source).toBe("tcgdex");
    expect(annotations.runId).toBe("tcgdex-123");
    expect(annotations.unitId).toBe("set:me03");
    expect(annotations.mode).toBe("work");
    expect(annotations.status).toBe("succeeded");
    expect(annotations.rowsWritten).toBe(3);
  });
});
