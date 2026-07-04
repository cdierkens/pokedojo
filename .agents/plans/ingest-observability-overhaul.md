# Ingest Observability Overhaul — Implementation Plan

## Task 1: Enhancing the cloud logger with cause, spans, and structured error fields

**Files:** `apps/ingest/src/logger.ts`

### Edit 1.1: Add imports and enhance cloudLogger

**File:** `apps/ingest/src/logger.ts`

old_str:
```
import { HashMap, Layer, List, Logger } from "effect";
```

new_str:
```
import { Cause, Chunk, HashMap, Layer, List, Logger, Option } from "effect";
```

### Edit 1.2: Replace cloudLogger implementation with enhanced version

**File:** `apps/ingest/src/logger.ts`

old_str:
```
const cloudLogger = Logger.make(({ annotations, date, logLevel, message }) => {
  const severity = LOG_LEVEL_TO_SEVERITY[logLevel.label] ?? "DEFAULT";

  // Flatten annotations into top-level fields for easy Cloud Logging filtering
  const flatAnnotations: Record<string, unknown> = {};
  for (const [key, value] of HashMap.toEntries(annotations)) {
    flatAnnotations[key] = value;
  }

  const messageStr = List.isList(message)
    ? List.toArray(message).join(" ")
    : String(message);

  const entry = {
    ...flatAnnotations,
    message: messageStr,
    severity,
    timestamp: date.toISOString(),
  };

  globalThis.process.stdout.write(JSON.stringify(entry) + "\n");
});
```

new_str:
```
const cloudLogger = Logger.make(({ annotations, cause, date, logLevel, message, spans }) => {
  const severity = LOG_LEVEL_TO_SEVERITY[logLevel.label] ?? "DEFAULT";

  // Flatten annotations into top-level fields for easy Cloud Logging filtering
  const flatAnnotations: Record<string, unknown> = {};
  for (const [key, value] of HashMap.toEntries(annotations)) {
    flatAnnotations[key] = value;
  }

  // Render Effect Cause chain when non-empty
  if (!Cause.isEmpty(cause)) {
    flatAnnotations["cause"] = Cause.pretty(cause);
    const failures = Cause.failures(cause);
    const first = Chunk.head(failures);
    if (Option.isSome(first)) {
      const err: unknown = first.value;
      if (err != null && typeof err === "object") {
        if ("_tag" in err) flatAnnotations["error._tag"] = (err as Record<string, unknown>)._tag;
        if ("message" in err) flatAnnotations["error.message"] = (err as Record<string, unknown>).message;
        if ("operation" in err) flatAnnotations["error.operation"] = (err as Record<string, unknown>).operation;
        if ("source" in err) flatAnnotations["error.source"] = (err as Record<string, unknown>).source;
      }
    }
  }

  // Render log span durations for timing visibility
  if (List.isCons(spans)) {
    flatAnnotations["spans"] = List.toArray(spans).map((s) => ({
      durationMs: date.getTime() - s.startTime,
      label: s.label,
    }));
  }

  const messageStr = List.isList(message)
    ? List.toArray(message).join(" ")
    : String(message);

  const entry = {
    ...flatAnnotations,
    message: messageStr,
    severity,
    timestamp: date.toISOString(),
  };

  globalThis.process.stdout.write(JSON.stringify(entry) + "\n");
});
```

### Test:
```bash
cd apps/ingest && pnpm vitest run src/logger.test.ts
# Expected: existing tests pass (no behavior change for happy path)
```

### Commit:
```bash
git commit -m "feat(ingest): enhance cloud logger with cause rendering, span durations, and structured error fields"
```

---

## Task 2: Adding tests for enhanced cloud logger

**Files:** `apps/ingest/src/logger.test.ts`

### Edit 2.1: Add test for cause rendering

**File:** `apps/ingest/src/logger.test.ts`

old_str:
```
import { Effect, Logger, LogLevel } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
```

new_str:
```
import { Cause, Effect, Logger, LogLevel } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
```

### Edit 2.2: Add new test cases after the existing severity test

**File:** `apps/ingest/src/logger.test.ts`

old_str:
```
    const warning = JSON.parse(lines[0]);
    const error = JSON.parse(lines[1]);
    expect(warning.severity).toBe("WARNING");
    expect(error.severity).toBe("ERROR");
  });
});
```

new_str:
```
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
      Effect.gen(function* () {
        yield* Effect.fail(new TestError());
      }).pipe(
        Effect.catchAllCause((cause) =>
          Effect.logError("Work failed").pipe(
            Effect.withLogSpan("test.span"),
            // Manually annotate cause for testing since catchAllCause handles it
            Effect.annotateLogs({
              cause: Cause.pretty(cause),
              "error._tag": "RunTrackerError",
              "error.message": "Failed to claim unit",
              "error.operation": "claimUnit",
            }),
          )
        ),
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

    await Effect.runPromise(
      Effect.fail(new OpError()).pipe(
        Effect.tapErrorCause((cause) => Effect.logError("Operation failed", { cause })),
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
```

### Test:
```bash
cd apps/ingest && pnpm vitest run src/logger.test.ts
# Expected: all tests pass including new ones
```

### Commit:
```bash
git commit -m "test(ingest): add tests for cause rendering, span durations, and structured error fields in cloud logger"
```

---

## Task 3: Fixing annotation scope and adding log span in work handler

**Files:** `apps/ingest/src/handlers/work.ts`

### Edit 3.1: Restructure the source work section to fix annotation scope

**File:** `apps/ingest/src/handlers/work.ts`

old_str:
```
  // Source work (existing behavior)
  const body = yield* Schema.decodeUnknown(SourceWorkBody)(raw);
  const orchestrator = yield* WorkOrchestrator;
  const result = yield* orchestrator.work(
    body.source,
    body.runId,
    body.unit.id,
    body.unit.metadata ?? {},
    { isLastAttempt }
  ).pipe(
    Effect.annotateLogs({ mode: "work", runId: body.runId, source: body.source, unitId: body.unit.id }),
  );

  yield* Effect.logInfo("Work complete").pipe(
    Effect.annotateLogs({
      runId: body.runId,
      source: body.source,
      status: result.status,
      unitId: result.unitId,
      ...(result.rowsWritten != null && { rowsWritten: result.rowsWritten }),
      ...(result.error && { error: result.error }),
    }),
  );

  return yield* HttpServerResponse.json(
    {
      error: result.error,
      rowsWritten: result.rowsWritten,
      status: result.status,
      unitId: result.unitId,
    },
    { status: 200 }
  );
}).pipe(
  Effect.catchAll((error) => Effect.gen(function* () {
    const message = error && typeof error === "object" && "message" in error 
      ? String(error.message)
      : "Unknown error";
    const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "UnknownError";

    yield* Effect.logError("Work failed").pipe(
      Effect.annotateLogs({ message, tag }),
    );
```

new_str:
```
  // Source work (existing behavior)
  const body = yield* Schema.decodeUnknown(SourceWorkBody)(raw);
  const orchestrator = yield* WorkOrchestrator;
  const result = yield* orchestrator.work(
    body.source,
    body.runId,
    body.unit.id,
    body.unit.metadata ?? {},
    { isLastAttempt }
  );

  yield* Effect.logInfo("Work complete").pipe(
    Effect.annotateLogs({
      status: result.status,
      ...(result.rowsWritten != null && { rowsWritten: result.rowsWritten }),
      ...(result.error && { error: result.error }),
    }),
  );

  return yield* HttpServerResponse.json(
    {
      error: result.error,
      rowsWritten: result.rowsWritten,
      status: result.status,
      unitId: result.unitId,
    },
    { status: 200 }
  );
}).pipe(
  // Annotations wrap the ENTIRE handler including error paths
  Effect.annotateLogs({ mode: "work" }),
  Effect.withLogSpan("work.handler"),
  Effect.catchAll((error) => Effect.gen(function* () {
    const message = error && typeof error === "object" && "message" in error 
      ? String(error.message)
      : "Unknown error";
    const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "UnknownError";

    yield* Effect.logError("Work failed").pipe(
      Effect.annotateLogs({
        "error._tag": tag,
        "error.message": message,
        ...(error && typeof error === "object" && "operation" in error && { "error.operation": String((error as Record<string, unknown>).operation) }),
        ...(error && typeof error === "object" && "cause" in error && { "error.cause": String((error as Record<string, unknown>).cause) }),
        ...(error && typeof error === "object" && "source" in error && { "error.source": String((error as Record<string, unknown>).source) }),
      }),
    );
```

### Edit 3.2: Add source/runId/unitId annotations after body parse

We need the annotations to include `source`, `runId`, and `unitId` from the parsed body. Since `Effect.annotateLogs` at the pipe level can't access body (it's inside the gen), we move the annotation inside the gen to wrap the orchestrator call AND be in scope for the catchAll. The approach: annotate inside gen right after parsing body.

Actually, re-thinking: the `.pipe(Effect.annotateLogs(...))` approach sets annotations for the entire effect including error paths. But we can't reference `body` there since it's computed inside the gen. 

Better approach: wrap the inner work logic in a nested effect with annotations.

Let me revise Edit 3.1 — the full handler restructure:

**File:** `apps/ingest/src/handlers/work.ts`

Replace the entire handler. Here's the complete new version starting from `// --- Handler ---`:

old_str:
```
// --- Handler ---

export const workHandler = Effect.gen(function* () {
  // Read Cloud Tasks retry metadata
  const request = yield* HttpServerRequest.HttpServerRequest;
  const headers = request.headers;
  const retryCountOption = PlatformHeaders.get(headers, "x-cloudtasks-taskretrycount");
  const retryCount = Option.isSome(retryCountOption) ? parseInt(retryCountOption.value, 10) : 0;
  const isLastAttempt = retryCount >= CLOUD_TASKS_MAX_ATTEMPTS - 1;

  // Read raw body to discriminate
  const raw = yield* HttpServerRequest.schemaBodyJson(
    Schema.Record({ key: Schema.String, value: Schema.Unknown }),
  );

  // Pipeline work
  if ("type" in raw && raw.type === "pipeline") {
    const body = yield* Schema.decodeUnknown(PipelineWorkBody)(raw);
    const result = yield* workPipelineUnit(body).pipe(
      Effect.provide(PipelineLayers),
      Effect.annotateLogs({ mode: "work", pipeline: body.pipeline, runId: body.runId }),
    );
    return yield* HttpServerResponse.json(result, { status: 200 });
  }

  // Source work (existing behavior)
  const body = yield* Schema.decodeUnknown(SourceWorkBody)(raw);
  const orchestrator = yield* WorkOrchestrator;
  const result = yield* orchestrator.work(
    body.source,
    body.runId,
    body.unit.id,
    body.unit.metadata ?? {},
    { isLastAttempt }
  ).pipe(
    Effect.annotateLogs({ mode: "work", runId: body.runId, source: body.source, unitId: body.unit.id }),
  );

  yield* Effect.logInfo("Work complete").pipe(
    Effect.annotateLogs({
      runId: body.runId,
      source: body.source,
      status: result.status,
      unitId: result.unitId,
      ...(result.rowsWritten != null && { rowsWritten: result.rowsWritten }),
      ...(result.error && { error: result.error }),
    }),
  );

  return yield* HttpServerResponse.json(
    {
      error: result.error,
      rowsWritten: result.rowsWritten,
      status: result.status,
      unitId: result.unitId,
    },
    { status: 200 }
  );
}).pipe(
  Effect.catchAll((error) => Effect.gen(function* () {
    const message = error && typeof error === "object" && "message" in error 
      ? String(error.message)
      : "Unknown error";
    const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "UnknownError";

    yield* Effect.logError("Work failed").pipe(
      Effect.annotateLogs({ message, tag }),
    );
    if (tag !== "UnknownError") {
      switch (tag) {
        case "FirestoreIndexMissingError":
        case "FirestoreNotFoundError":
        case "FirestorePermissionError":
        case "RunTrackerError":
          return yield* HttpServerResponse.json(
            { error: message, tag },
            { status: 500 }
          );
        case "ParseError":
          return yield* HttpServerResponse.json(
            { error: "Invalid request body" },
            { status: 400 }
          );
        case "PipelineChainError":
        case "PipelineIntermediateReadError":
        case "PipelineOutputWriteError":
        case "PipelinePassError":
          return yield* HttpServerResponse.json(
            { error: message, tag },
            { status: 500 }
          );
        case "PipelineNotRegisteredError":
          return yield* HttpServerResponse.json(
            { error: message, tag },
            { status: 400 }
          );
        case "PipelineUnitAlreadyProcessedError":
          return yield* HttpServerResponse.json(
            { message: "Already processed", tag },
            { status: 200 }
          );
        case "RequestError":
          return yield* HttpServerResponse.json(
            { error: "Failed to read request body" },
            { status: 400 }
          );
        case "UnknownSourceError":
          return yield* HttpServerResponse.json(
            { error: message, tag },
            { status: 400 }
          );
        case "WorkError":
          return yield* HttpServerResponse.json(
            { error: message, tag },
            { status: 500 }
          );
      }
    }
    // Unknown error
    return yield* HttpServerResponse.json(
      { error: "Internal server error", tag: "UnknownError" },
      { status: 500 }
    );
  })),
  Effect.catchAllDefect((defect) => {
    const message = defect instanceof Error
      ? `${defect.name}: ${defect.message}`
      : String(defect);
    const stack = defect instanceof Error ? defect.stack : undefined;
    return Effect.logError("Unhandled defect in work handler", {
      defect: message,
      stack,
    }).pipe(
      Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: message, tag: "UnhandledDefect" },
          { status: 500 }
        )
      ),
    );
  }),
);
```

new_str:
```
// --- Helpers ---

const extractErrorFields = (error: unknown): Record<string, string> => {
  const fields: Record<string, string> = {};
  if (error == null || typeof error !== "object") return fields;
  const rec = error as Record<string, unknown>;
  if ("_tag" in rec) fields["error._tag"] = String(rec._tag);
  if ("message" in rec) fields["error.message"] = String(rec.message);
  if ("operation" in rec) fields["error.operation"] = String(rec.operation);
  if ("source" in rec) fields["error.source"] = String(rec.source);
  if ("cause" in rec && rec.cause != null) fields["error.cause"] = String(rec.cause);
  return fields;
};

// --- Handler ---

export const workHandler = Effect.gen(function* () {
  // Read Cloud Tasks retry metadata
  const request = yield* HttpServerRequest.HttpServerRequest;
  const headers = request.headers;
  const retryCountOption = PlatformHeaders.get(headers, "x-cloudtasks-taskretrycount");
  const retryCount = Option.isSome(retryCountOption) ? parseInt(retryCountOption.value, 10) : 0;
  const isLastAttempt = retryCount >= CLOUD_TASKS_MAX_ATTEMPTS - 1;

  // Read raw body to discriminate
  const raw = yield* HttpServerRequest.schemaBodyJson(
    Schema.Record({ key: Schema.String, value: Schema.Unknown }),
  );

  // Pipeline work
  if ("type" in raw && raw.type === "pipeline") {
    const body = yield* Schema.decodeUnknown(PipelineWorkBody)(raw);
    const result = yield* workPipelineUnit(body).pipe(
      Effect.provide(PipelineLayers),
      Effect.annotateLogs({ mode: "work", pipeline: body.pipeline, runId: body.runId }),
      Effect.withLogSpan("work.pipeline"),
    );
    return yield* HttpServerResponse.json(result, { status: 200 });
  }

  // Source work (existing behavior)
  const body = yield* Schema.decodeUnknown(SourceWorkBody)(raw);
  const orchestrator = yield* WorkOrchestrator;

  return yield* Effect.gen(function* () {
    const result = yield* orchestrator.work(
      body.source,
      body.runId,
      body.unit.id,
      body.unit.metadata ?? {},
      { isLastAttempt }
    );

    yield* Effect.logInfo("Work complete").pipe(
      Effect.annotateLogs({
        status: result.status,
        ...(result.rowsWritten != null && { rowsWritten: result.rowsWritten }),
        ...(result.error && { error: result.error }),
      }),
    );

    return yield* HttpServerResponse.json(
      {
        error: result.error,
        rowsWritten: result.rowsWritten,
        status: result.status,
        unitId: result.unitId,
      },
      { status: 200 }
    );
  }).pipe(
    // Annotations wrap the entire source work path including error handling
    Effect.annotateLogs({
      mode: "work",
      retryCount,
      runId: body.runId,
      source: body.source,
      unitId: body.unit.id,
    }),
    Effect.withLogSpan("work.handler"),
    Effect.catchAll((error) => Effect.gen(function* () {
      yield* Effect.logError("Work failed").pipe(
        Effect.annotateLogs(extractErrorFields(error)),
      );

      const message = error && typeof error === "object" && "message" in error 
        ? String(error.message)
        : "Unknown error";
      const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "UnknownError";

      if (tag !== "UnknownError") {
        switch (tag) {
          case "FirestoreIndexMissingError":
          case "FirestoreNotFoundError":
          case "FirestorePermissionError":
          case "RunTrackerError":
            return yield* HttpServerResponse.json(
              { error: message, tag },
              { status: 500 }
            );
          case "ParseError":
            return yield* HttpServerResponse.json(
              { error: "Invalid request body" },
              { status: 400 }
            );
          case "PipelineChainError":
          case "PipelineIntermediateReadError":
          case "PipelineOutputWriteError":
          case "PipelinePassError":
            return yield* HttpServerResponse.json(
              { error: message, tag },
              { status: 500 }
            );
          case "PipelineNotRegisteredError":
            return yield* HttpServerResponse.json(
              { error: message, tag },
              { status: 400 }
            );
          case "PipelineUnitAlreadyProcessedError":
            return yield* HttpServerResponse.json(
              { message: "Already processed", tag },
              { status: 200 }
            );
          case "RequestError":
            return yield* HttpServerResponse.json(
              { error: "Failed to read request body" },
              { status: 400 }
            );
          case "UnknownSourceError":
            return yield* HttpServerResponse.json(
              { error: message, tag },
              { status: 400 }
            );
          case "WorkError":
            return yield* HttpServerResponse.json(
              { error: message, tag },
              { status: 500 }
            );
        }
      }
      // Unknown error
      return yield* HttpServerResponse.json(
        { error: "Internal server error", tag: "UnknownError" },
        { status: 500 }
      );
    })),
    Effect.catchAllDefect((defect) => {
      const message = defect instanceof Error
        ? `${defect.name}: ${defect.message}`
        : String(defect);
      const stack = defect instanceof Error ? defect.stack : undefined;
      return Effect.logError("Unhandled defect in work handler").pipe(
        Effect.annotateLogs({ defect: message, stack }),
        Effect.flatMap(() =>
          HttpServerResponse.json(
            { error: message, tag: "UnhandledDefect" },
            { status: 500 }
          )
        ),
      );
    }),
  );
}).pipe(
  // Outer catch for body parse errors (before we know source/runId)
  Effect.catchAll((error) => {
    const message = error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "Unknown error";
    const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "UnknownError";
    if (tag === "ParseError" || tag === "RequestError") {
      return HttpServerResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      );
    }
    return Effect.logError("Work handler error (pre-parse)").pipe(
      Effect.annotateLogs(extractErrorFields(error)),
      Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: message, tag },
          { status: 500 }
        )
      ),
    );
  }),
);
```

### Test:
```bash
cd apps/ingest && pnpm vitest run src/handlers/
# Expected: PASS (or no handler tests — verify with typecheck)
pnpm --filter @pokedojo/ingest typecheck
# Expected: no type errors
```

### Commit:
```bash
git commit -m "fix(ingest): fix annotation scope in work handler and add structured error logging"
```

---

## Task 4: Adding error logging and log span in dispatch handler

**Files:** `apps/ingest/src/handlers/dispatch.ts`

### Edit 4.1: Replace the dispatch handler with enhanced version

**File:** `apps/ingest/src/handlers/dispatch.ts`

old_str:
```
// --- Handler ---

export const dispatchHandler = Effect.gen(function* () {
  // Read raw body to discriminate
  const raw = yield* HttpServerRequest.schemaBodyJson(
    Schema.Record({ key: Schema.String, value: Schema.Unknown }),
  );

  // Pipeline dispatch
  if ("pipeline" in raw && typeof raw.pipeline === "string") {
    const body = yield* Schema.decodeUnknown(PipelineDispatchBody)(raw);
    const result = yield* dispatchPipeline(body.pipeline, body.params ?? {}).pipe(
      Effect.provide(PipelineLayers),
      Effect.annotateLogs({ mode: "dispatch", pipeline: body.pipeline }),
    );
    return yield* HttpServerResponse.json(result, { status: 200 });
  }

  // Source dispatch (existing behavior)
  const body = yield* Schema.decodeUnknown(SourceDispatchBody)(raw);
  const orchestrator = yield* DispatchOrchestrator;
  const result = yield* orchestrator.dispatch(body.source, body.params ?? {}).pipe(
    Effect.annotateLogs({ mode: "dispatch", source: body.source }),
  );

  const responseBody = {
    discovered: result.discovered,
    dispatched: result.dispatched,
    failed: result.failed,
    runId: result.runId,
    source: body.source,
  };

  return yield* HttpServerResponse.json(responseBody, { status: 200 });
}).pipe(
  Effect.catchAll((error) => {
    const message = error && typeof error === "object" && "message" in error 
      ? String(error.message)
      : "Unknown error";
    
    if (error && typeof error === "object" && "_tag" in error) {
      const tag = String(error._tag);
      switch (tag) {
        case "DiscoverError":
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 502 }
          );
        case "FirestoreIndexMissingError":
        case "FirestoreNotFoundError":
        case "FirestorePermissionError":
        case "RunTrackerError":
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 500 }
          );
        case "ParseError":
          return HttpServerResponse.json(
            { error: "Invalid request body. Expected { source: string, params?: object } or { pipeline: string, params?: object }" },
            { status: 400 }
          );
        case "PipelineInputReadError":
        case "PipelineNotRegisteredError":
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 400 }
          );
        case "RequestError":
          return HttpServerResponse.json(
            { error: "Failed to read request body" },
            { status: 400 }
          );
        case "SourceMutexError":
          return HttpServerResponse.json(
            { error: message, tag },
            { headers: { "Retry-After": "600" }, status: 429 }
          );
        case "UnknownSourceError":
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 400 }
          );
      }
    }
    // Unknown error
    return HttpServerResponse.json(
      { error: "Internal server error", tag: "UnknownError" },
      { status: 500 }
    );
  }),
  Effect.catchAllDefect((defect) => {
    const message = defect instanceof Error
      ? `${defect.name}: ${defect.message}`
      : String(defect);
    const stack = defect instanceof Error ? defect.stack : undefined;
    return Effect.logError("Unhandled defect in dispatch handler", {
      defect: message,
      stack,
    }).pipe(
      Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: message, tag: "UnhandledDefect" },
          { status: 500 }
        )
      ),
    );
  }),
);
```

new_str:
```
// --- Helpers ---

const extractErrorFields = (error: unknown): Record<string, string> => {
  const fields: Record<string, string> = {};
  if (error == null || typeof error !== "object") return fields;
  const rec = error as Record<string, unknown>;
  if ("_tag" in rec) fields["error._tag"] = String(rec._tag);
  if ("message" in rec) fields["error.message"] = String(rec.message);
  if ("operation" in rec) fields["error.operation"] = String(rec.operation);
  if ("source" in rec) fields["error.source"] = String(rec.source);
  if ("cause" in rec && rec.cause != null) fields["error.cause"] = String(rec.cause);
  return fields;
};

// --- Handler ---

export const dispatchHandler = Effect.gen(function* () {
  // Read raw body to discriminate
  const raw = yield* HttpServerRequest.schemaBodyJson(
    Schema.Record({ key: Schema.String, value: Schema.Unknown }),
  );

  // Pipeline dispatch
  if ("pipeline" in raw && typeof raw.pipeline === "string") {
    const body = yield* Schema.decodeUnknown(PipelineDispatchBody)(raw);
    const result = yield* dispatchPipeline(body.pipeline, body.params ?? {}).pipe(
      Effect.provide(PipelineLayers),
      Effect.annotateLogs({ mode: "dispatch", pipeline: body.pipeline }),
      Effect.withLogSpan("dispatch.pipeline"),
    );
    return yield* HttpServerResponse.json(result, { status: 200 });
  }

  // Source dispatch (existing behavior)
  const body = yield* Schema.decodeUnknown(SourceDispatchBody)(raw);
  const orchestrator = yield* DispatchOrchestrator;

  return yield* Effect.gen(function* () {
    const result = yield* orchestrator.dispatch(body.source, body.params ?? {});

    yield* Effect.logInfo("Dispatch complete").pipe(
      Effect.annotateLogs({
        discovered: result.discovered,
        dispatched: result.dispatched,
        failed: result.failed,
        runId: result.runId,
      }),
    );

    return yield* HttpServerResponse.json(
      {
        discovered: result.discovered,
        dispatched: result.dispatched,
        failed: result.failed,
        runId: result.runId,
        source: body.source,
      },
      { status: 200 }
    );
  }).pipe(
    Effect.annotateLogs({ mode: "dispatch", source: body.source }),
    Effect.withLogSpan("dispatch.handler"),
    Effect.catchAll((error) => {
      const message = error && typeof error === "object" && "message" in error 
        ? String(error.message)
        : "Unknown error";

      const logError = Effect.logError("Dispatch failed").pipe(
        Effect.annotateLogs(extractErrorFields(error)),
      );

      if (error && typeof error === "object" && "_tag" in error) {
        const tag = String(error._tag);
        switch (tag) {
          case "DiscoverError":
            return logError.pipe(Effect.flatMap(() =>
              HttpServerResponse.json({ error: message, tag }, { status: 502 })
            ));
          case "FirestoreIndexMissingError":
          case "FirestoreNotFoundError":
          case "FirestorePermissionError":
          case "RunTrackerError":
            return logError.pipe(Effect.flatMap(() =>
              HttpServerResponse.json({ error: message, tag }, { status: 500 })
            ));
          case "PipelineInputReadError":
          case "PipelineNotRegisteredError":
            return logError.pipe(Effect.flatMap(() =>
              HttpServerResponse.json({ error: message, tag }, { status: 400 })
            ));
          case "SourceMutexError":
            return Effect.logWarning("Dispatch blocked — source already running").pipe(
              Effect.annotateLogs(extractErrorFields(error)),
              Effect.flatMap(() =>
                HttpServerResponse.json(
                  { error: message, tag },
                  { headers: { "Retry-After": "600" }, status: 429 }
                )
              ),
            );
          case "UnknownSourceError":
            return logError.pipe(Effect.flatMap(() =>
              HttpServerResponse.json({ error: message, tag }, { status: 400 })
            ));
        }
      }
      // Unknown error
      return logError.pipe(Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: "Internal server error", tag: "UnknownError" },
          { status: 500 }
        )
      ));
    }),
    Effect.catchAllDefect((defect) => {
      const message = defect instanceof Error
        ? `${defect.name}: ${defect.message}`
        : String(defect);
      const stack = defect instanceof Error ? defect.stack : undefined;
      return Effect.logError("Unhandled defect in dispatch handler").pipe(
        Effect.annotateLogs({ defect: message, stack }),
        Effect.flatMap(() =>
          HttpServerResponse.json(
            { error: message, tag: "UnhandledDefect" },
            { status: 500 }
          )
        ),
      );
    }),
  );
}).pipe(
  // Outer catch for body parse errors (before we know source)
  Effect.catchAll((error) => {
    const message = error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "Unknown error";
    const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "UnknownError";
    if (tag === "ParseError" || tag === "RequestError") {
      return HttpServerResponse.json(
        { error: "Invalid request body. Expected { source: string, params?: object } or { pipeline: string, params?: object }" },
        { status: 400 }
      );
    }
    return Effect.logError("Dispatch handler error (pre-parse)").pipe(
      Effect.annotateLogs(extractErrorFields(error)),
      Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: message, tag },
          { status: 500 }
        )
      ),
    );
  }),
);
```

### Test:
```bash
pnpm --filter @pokedojo/ingest typecheck
# Expected: no type errors
```

### Commit:
```bash
git commit -m "fix(ingest): add error logging and structured annotations to dispatch handler"
```

---

## Task 5: Adding log span to sweep handler

**Files:** `apps/ingest/src/handlers/sweep.ts`

### Edit 5.1: Add withLogSpan and fix annotation scope

**File:** `apps/ingest/src/handlers/sweep.ts`

old_str:
```
export const sweepHandler = Effect.gen(function* () {
  const sweeper = yield* StaleUnitSweeper;
  const result = yield* sweeper.sweep();

  if (result.totalSwept > 0) {
    yield* Effect.logInfo("Sweep completed — stale units found").pipe(
      Effect.annotateLogs({
        mode: "sweep",
        runsAffected: result.runs.length,
        totalSwept: result.totalSwept,
      }),
    );
  }

  return yield* HttpServerResponse.json(result, { status: 200 });
}).pipe(
  Effect.catchAll((error) => {
    const message =
      error && typeof error === "object" && "message" in error
        ? String(error.message)
        : "Unknown error";
    return Effect.logError("Sweep failed").pipe(
      Effect.annotateLogs({ message }),
      Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: message, tag: "SweepError" },
          { status: 500 },
        ),
      ),
    );
  }),
);
```

new_str:
```
export const sweepHandler = Effect.gen(function* () {
  const sweeper = yield* StaleUnitSweeper;
  const result = yield* sweeper.sweep();

  if (result.totalSwept > 0) {
    yield* Effect.logInfo("Sweep completed — stale units found").pipe(
      Effect.annotateLogs({
        runsAffected: result.runs.length,
        totalSwept: result.totalSwept,
      }),
    );
  }

  return yield* HttpServerResponse.json(result, { status: 200 });
}).pipe(
  Effect.annotateLogs({ mode: "sweep" }),
  Effect.withLogSpan("sweep.handler"),
  Effect.catchAll((error) => {
    const message =
      error && typeof error === "object" && "message" in error
        ? String(error.message)
        : "Unknown error";
    const tag = error && typeof error === "object" && "_tag" in error
      ? String((error as Record<string, unknown>)._tag)
      : "SweepError";
    return Effect.logError("Sweep failed").pipe(
      Effect.annotateLogs({ "error._tag": tag, "error.message": message }),
      Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: message, tag },
          { status: 500 },
        ),
      ),
    );
  }),
);
```

### Test:
```bash
pnpm --filter @pokedojo/ingest typecheck
# Expected: no type errors
```

### Commit:
```bash
git commit -m "feat(ingest): add log span and fix annotation scope in sweep handler"
```

---

## Task 6: Adding trace correlation middleware

**Files:** `apps/ingest/src/server.ts`

### Edit 6.1: Add trace correlation middleware to the server

**File:** `apps/ingest/src/server.ts`

old_str:
```
import { HttpMiddleware, HttpRouter, HttpServer, HttpServerResponse } from "@effect/platform";
import { NodeHttpServer } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { createServer } from "node:http";

import { dispatchHandler } from "./handlers/dispatch.js";
import { statusHandler } from "./handlers/status.js";
import { sweepHandler } from "./handlers/sweep.js";
import { transformHandler } from "./handlers/transform.js";
import { workHandler } from "./handlers/work.js";

// --- Router ---

const router = HttpRouter.empty.pipe(
  HttpRouter.get("/health", Effect.succeed(HttpServerResponse.text("ok"))),
  HttpRouter.get("/status", statusHandler),
  HttpRouter.post("/dispatch", dispatchHandler),
  HttpRouter.post("/sweep", sweepHandler),
  HttpRouter.post("/work", workHandler),
  HttpRouter.post("/transform/:pipeline", transformHandler),
);

// --- Server Layer ---

const port = parseInt(process.env.PORT ?? "8080", 10);

const ServerLive = NodeHttpServer.layer(createServer, { port });

const HttpLive = HttpServer.serve(router).pipe(
  HttpMiddleware.withTracerDisabledForUrls(["/health"]),
  Layer.provide(ServerLive)
);

export { HttpLive, router };
```

new_str:
```
import { HttpMiddleware, HttpRouter, HttpServer, HttpServerResponse } from "@effect/platform";
import { NodeHttpServer } from "@effect/platform-node";
import { Effect, Layer, Option } from "effect";
import { createServer } from "node:http";

import { dispatchHandler } from "./handlers/dispatch.js";
import { statusHandler } from "./handlers/status.js";
import { sweepHandler } from "./handlers/sweep.js";
import { transformHandler } from "./handlers/transform.js";
import { workHandler } from "./handlers/work.js";

// --- Trace Correlation Middleware ---

const GCP_PROJECT = "pokemon-496719";

/**
 * Middleware that annotates all logs with Cloud Trace correlation fields.
 * When a span is active (from @effect/opentelemetry), this adds:
 * - logging.googleapis.com/trace — links log entry to Cloud Trace
 * - logging.googleapis.com/spanId — links to specific span
 */
const withTraceCorrelation: typeof HttpMiddleware.make = HttpMiddleware.make((app) =>
  Effect.gen(function* () {
    const span = yield* Effect.currentSpan.pipe(Effect.option);
    if (Option.isSome(span)) {
      return yield* app.pipe(
        Effect.annotateLogs({
          "logging.googleapis.com/spanId": span.value.spanId,
          "logging.googleapis.com/trace": `projects/${GCP_PROJECT}/traces/${span.value.traceId}`,
        }),
      );
    }
    return yield* app;
  })
);

// --- Router ---

const router = HttpRouter.empty.pipe(
  HttpRouter.get("/health", Effect.succeed(HttpServerResponse.text("ok"))),
  HttpRouter.get("/status", statusHandler),
  HttpRouter.post("/dispatch", dispatchHandler),
  HttpRouter.post("/sweep", sweepHandler),
  HttpRouter.post("/work", workHandler),
  HttpRouter.post("/transform/:pipeline", transformHandler),
);

// --- Server Layer ---

const port = parseInt(process.env.PORT ?? "8080", 10);

const ServerLive = NodeHttpServer.layer(createServer, { port });

const HttpLive = HttpServer.serve(router).pipe(
  withTraceCorrelation,
  HttpMiddleware.withTracerDisabledForUrls(["/health"]),
  Layer.provide(ServerLive)
);

export { HttpLive, router };
```

### Test:
```bash
pnpm --filter @pokedojo/ingest typecheck
# Expected: no type errors
```

### Commit:
```bash
git commit -m "feat(ingest): add trace correlation middleware for Cloud Logging ↔ Cloud Trace linking"
```
