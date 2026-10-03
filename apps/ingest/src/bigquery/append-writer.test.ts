import { Effect, Either, Fiber, TestClock, TestContext } from "effect";
import { describe, expect, it } from "vitest";

import type { AppendResponse, AppendWriter, JsonRow } from "./ingest.js";

import { makeReconnectingAppender } from "./ingest.js";

type Behaviour = "error-code" | "hang" | "ok" | "reject" | "row-error";

const harness = (behaviours: Behaviour[]) => {
  const writers: { closed: boolean; id: number }[] = [];
  let call = 0;
  const openWriter = Effect.sync((): AppendWriter => {
    const state = { closed: false, id: writers.length };
    writers.push(state);
    return {
      appendRows: () => ({
        getResult: (): Promise<AppendResponse> => {
          const b = behaviours[call++] ?? "ok";
          if (b === "hang") return Promise.withResolvers<AppendResponse>().promise;
          if (b === "reject") return Promise.reject(new Error("stream reset"));
          if (b === "error-code") return Promise.resolve({ error: { code: 14, message: "unavailable" } });
          if (b === "row-error") return Promise.resolve({ rowErrors: [{ index: 0, message: "bad field" }] });
          return Promise.resolve({});
        },
      }),
      close: () => {
        state.closed = true;
      },
    };
  });
  return { openWriter, writers };
};

const rows: JsonRow[] = [
  {
    category: "news",
    content_hash: "h",
    content_type: "article",
    ingested_at: new Date("2026-10-01T00:00:00Z"),
    metadata: null,
    published_at: null,
    row_id: "r1",
    run_id: "run",
    source: "rss",
    source_item_id: "i1",
    tags: [],
    title: "t",
  },
];

const run = <A, E>(effect: Effect.Effect<A, E>) =>
  Effect.runPromise(effect.pipe(Effect.provide(TestContext.TestContext)));

describe("makeReconnectingAppender", () => {
  it("opens one writer lazily and reuses it across appends", async () => {
    const h = harness(["ok", "ok"]);
    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const append = yield* makeReconnectingAppender(h.openWriter);
          expect(h.writers).toHaveLength(0);
          yield* append(rows);
          yield* append(rows);
        }),
      ),
    );
    expect(h.writers).toHaveLength(1);
    expect(h.writers[0]?.closed).toBe(true); // closed by the scope finalizer
  });

  it("times out a hung append, closes that writer, and reconnects on the next append", async () => {
    const h = harness(["hang", "ok"]);
    const result = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const append = yield* makeReconnectingAppender(h.openWriter, "10 seconds");
          const fiber = yield* Effect.fork(Effect.either(append(rows)));
          yield* TestClock.adjust("10 seconds");
          const first = yield* Fiber.join(fiber);
          const closedAfterTimeout = h.writers[0]?.closed;
          yield* append(rows);
          return { closedAfterTimeout, first };
        }),
      ),
    );
    expect(Either.isLeft(result.first) && result.first.left.retryable).toBe(true);
    expect(Either.isLeft(result.first) && result.first.left.message).toMatch(/timed out after 10s/);
    expect(result.closedAfterTimeout).toBe(true);
    expect(h.writers).toHaveLength(2);
  });

  it("reconnects after a rejected append or a stream-level error code", async () => {
    const h = harness(["reject", "error-code", "ok"]);
    const outcomes = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const append = yield* makeReconnectingAppender(h.openWriter);
          const a = yield* Effect.either(append(rows));
          const b = yield* Effect.either(append(rows));
          const c = yield* Effect.either(append(rows));
          return [a, b, c].map((e) => (Either.isLeft(e) ? e.left.retryable : "ok"));
        }),
      ),
    );
    expect(outcomes).toEqual([true, true, "ok"]);
    expect(h.writers).toHaveLength(3);
  });

  it("keeps the writer on row-level rejections, which are not retryable", async () => {
    const h = harness(["row-error", "ok"]);
    const first = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const append = yield* makeReconnectingAppender(h.openWriter);
          const r = yield* Effect.either(append(rows));
          yield* append(rows);
          return r;
        }),
      ),
    );
    expect(Either.isLeft(first) && first.left.retryable).toBe(false);
    expect(Either.isLeft(first) && first.left.details?.[0]).toMatchObject({ message: "bad field", row_id: "r1" });
    expect(h.writers).toHaveLength(1);
  });
});
