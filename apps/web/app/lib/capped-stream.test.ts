// @vitest-environment node
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { readCappedRequestBody } from "./capped-stream";

const errors = {
  tooLarge: () => "too-large" as const,
  unreadable: () => "unreadable" as const,
};

const streamSource = (chunks: string[], headers: Record<string, string> = {}) => ({
  body: new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  }),
  headers: new Headers(headers),
});

const run = (source: Parameters<typeof readCappedRequestBody>[0], limit: number, drainDeadlineMs = 5_000) =>
  Effect.runPromise(Effect.either(readCappedRequestBody(source, limit, drainDeadlineMs, errors)));

describe("readCappedRequestBody", () => {
  it("reads stream chunks under the limit", async () => {
    const result = await run(streamSource(["ab", "cd"]), 4);
    expect(result).toMatchObject({ _tag: "Right" });
    if (result._tag === "Right") expect(new TextDecoder().decode(result.right)).toBe("abcd");
  });

  it("fails unreadable for a null body without a declared length", async () => {
    expect(await run({ body: null, headers: new Headers() }, 10)).toMatchObject({ _tag: "Left", left: "unreadable" });
  });

  it("fails too-large for declared overflow even when the body is null", async () => {
    const result = await run({ body: null, headers: new Headers({ "content-length": "11" }) }, 10);
    expect(result).toMatchObject({ _tag: "Left", left: "too-large" });
  });

  it("drains streamed overflow, releases the lock, and does not cancel", async () => {
    let cancelled = false;
    let pulls = 0;
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>(
      {
        cancel() {
          cancelled = true;
        },
        pull(controller) {
          pulls += 1;
          if (pulls === 1) controller.enqueue(new TextEncoder().encode("x".repeat(10)));
          else if (pulls === 2) controller.enqueue(new TextEncoder().encode("tail"));
          else controller.close();
        },
      },
      new CountQueuingStrategy({ highWaterMark: 0 }),
    );
    const result = await run({ body, headers: new Headers() }, 5);
    expect(result).toMatchObject({ _tag: "Left", left: "too-large" });
    expect(pulls).toBe(3);
    expect(cancelled).toBe(false);
    expect(body.locked).toBe(false);
  });

  it("cancels the stream and fails too-large when streamed-overflow drain times out", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      cancel() {
        cancelled = true;
      },
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(10)));
      },
    });
    const result = await run({ body, headers: new Headers() }, 5, 20);
    expect(result).toMatchObject({ _tag: "Left", left: "too-large" });
    expect(cancelled).toBe(true);
  });

  it("cancels the stream and fails too-large when declared-overflow drain times out", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      cancel() {
        cancelled = true;
      },
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(11)));
      },
    });
    const result = await run({ body, headers: new Headers({ "content-length": "11" }) }, 10, 20);
    expect(result).toMatchObject({ _tag: "Left", left: "too-large" });
    expect(cancelled).toBe(true);
  });

  it("fails unreadable when a stream read errors before completion", async () => {
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) {
        controller.error(new Error("connection reset"));
      },
    });
    const result = await run({ body, headers: new Headers() }, 10);
    expect(result).toMatchObject({ _tag: "Left", left: "unreadable" });
  });
});
