import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { createInMemorySink } from "../in-memory-sink.js";

describe("InMemorySink", () => {
  it("captures written outputs", async () => {
    const sink = createInMemorySink("test-collection");

    const result = await Effect.runPromise(
      sink.write(
        [{ id: "a" }, { id: "b" }],
        { params: {}, pipelineName: "test", runId: "run-1" },
      ),
    );

    expect(result.collection).toBe("test-collection");
    expect(result.documentsWritten).toBe(2);
    expect(sink.captures).toHaveLength(1);
    expect(sink.captures[0]?.outputs).toEqual([{ id: "a" }, { id: "b" }]);
    expect(sink.totalWritten).toBe(2);
  });

  it("accumulates across multiple writes", async () => {
    const sink = createInMemorySink();

    await Effect.runPromise(
      sink.write([{ x: 1 }], { params: {}, pipelineName: "p", runId: "r1" }),
    );
    await Effect.runPromise(
      sink.write([{ x: 2 }, { x: 3 }], { params: {}, pipelineName: "p", runId: "r2" }),
    );

    expect(sink.captures).toHaveLength(2);
    expect(sink.totalWritten).toBe(3);
  });

  it("resets captured data", async () => {
    const sink = createInMemorySink();

    await Effect.runPromise(
      sink.write([{ x: 1 }], { params: {}, pipelineName: "p", runId: "r1" }),
    );
    expect(sink.totalWritten).toBe(1);

    sink.reset();

    expect(sink.captures).toHaveLength(0);
    expect(sink.totalWritten).toBe(0);
  });

  it("defaults collection to 'in-memory'", async () => {
    const sink = createInMemorySink();

    const result = await Effect.runPromise(
      sink.write([], { params: {}, pipelineName: "p", runId: "r1" }),
    );

    expect(result.collection).toBe("in-memory");
    expect(result.documentsWritten).toBe(0);
  });
});
