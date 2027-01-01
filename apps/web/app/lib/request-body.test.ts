// @vitest-environment node
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  MAX_BODY_DRAIN_MS,
  MAX_FORM_BODY_BYTES,
  MAX_REQUEST_BODY_BYTES,
  MAX_SNAPSHOT_BYTES,
  readCappedBytes,
  readCappedFormData,
} from "./request-body";

const source = (text: string, headers: Record<string, string> = {}) => ({
  body: new Response(text).body,
  headers: new Headers(headers),
});

const streamSource = (chunks: string[], headers: Record<string, string> = {}) => ({
  body: new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  }),
  headers: new Headers(headers),
});

describe("request body caps", () => {
  it("parses a bounded form body", async () => {
    const form = await Effect.runPromise(
      readCappedFormData(source("email=trainer%40example.com", { "content-type": "application/x-www-form-urlencoded" }), 1024),
    );
    expect(form.get("email")).toBe("trainer@example.com");
  });

  it("rejects on declared Content-Length before reading", async () => {
    const result = await Effect.runPromise(
      Effect.either(
        readCappedFormData(
          source("email=a", { "content-length": String(MAX_FORM_BODY_BYTES + 1), "content-type": "application/x-www-form-urlencoded" }),
          MAX_FORM_BODY_BYTES,
        ),
      ),
    );
    expect(result).toMatchObject({ _tag: "Left", left: { reason: "too-large" } });
  });

  it("rejects a chunked stream over the cap with a small or missing Content-Length", async () => {
    const result = await Effect.runPromise(
      Effect.either(
        readCappedFormData(
          streamSource(["x".repeat(100), "y".repeat(100)], { "content-type": "application/x-www-form-urlencoded" }),
          150,
        ),
      ),
    );
    expect(result).toMatchObject({ _tag: "Left", left: { reason: "too-large" } });
  });

  it("releases the stream without cancelling on streamed overflow", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      cancel() {
        cancelled = true;
      },
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(100)));
        controller.close();
      },
    });
    const result = await Effect.runPromise(Effect.either(readCappedBytes({ body, headers: new Headers() }, 50)));
    expect(result).toMatchObject({ _tag: "Left", left: { reason: "too-large" } });
    expect(cancelled).toBe(false);
    expect(body.locked).toBe(false);
  });

  it("bounds declared-overflow drain at the deadline and keeps too-large on drain read errors", async () => {
    let cancelled = false;
    const open = new ReadableStream<Uint8Array<ArrayBuffer>>({
      cancel() {
        cancelled = true;
      },
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(51)));
      },
    });
    const timeoutStarted = Date.now();
    const timedOut = await Effect.runPromise(
      Effect.either(readCappedBytes({ body: open, headers: new Headers({ "content-length": "51" }) }, 50, 20)),
    );
    const timeoutElapsed = Date.now() - timeoutStarted;
    expect(timedOut).toMatchObject({ _tag: "Left", left: { reason: "too-large" } });
    expect(cancelled).toBe(true);
    expect(timeoutElapsed).toBeLessThan(1_000);

    let readCancelled = false;
    const failing = new ReadableStream<Uint8Array<ArrayBuffer>>({
      cancel() {
        readCancelled = true;
      },
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(51)));
        setTimeout(() => {
          controller.error(new Error("read failed"));
        }, 5);
      },
    });
    const readStarted = Date.now();
    const readFailed = await Effect.runPromise(
      Effect.either(readCappedBytes({ body: failing, headers: new Headers({ "content-length": "51" }) }, 50, 100)),
    );
    const readElapsed = Date.now() - readStarted;
    expect(readFailed).toMatchObject({ _tag: "Left", left: { reason: "too-large" } });
    expect(readCancelled).toBe(false);
    expect(failing.locked).toBe(false);
    expect(readElapsed).toBeLessThan(90);
  });

  it("rejects malformed form data as unreadable", async () => {
    const result = await Effect.runPromise(
      Effect.either(readCappedFormData(source("email=a", { "content-type": "text/plain" }), 1024)),
    );
    expect(result).toMatchObject({ _tag: "Left", left: { reason: "unreadable" } });
  });

  it("rejects non-finite Content-Length values after draining and ignores invalid ones", async () => {
    let pulls = 0;
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>(
      {
        pull(controller) {
          pulls += 1;
          if (pulls === 1) controller.enqueue(new TextEncoder().encode("ti"));
          else if (pulls === 2) controller.enqueue(new TextEncoder().encode("ny"));
          else controller.close();
        },
      },
      new CountQueuingStrategy({ highWaterMark: 0 }),
    );
    const rejected = await Effect.runPromise(
      Effect.either(
        readCappedBytes({ body, headers: new Headers({ "content-length": "Infinity" }) }, MAX_REQUEST_BODY_BYTES),
      ),
    );
    expect(rejected).toMatchObject({ _tag: "Left", left: { reason: "too-large" } });
    expect(pulls).toBe(3);
    expect(body.locked).toBe(false);

    const accepted = await Effect.runPromise(
      Effect.either(readCappedBytes(source("tiny", { "content-length": "abc" }), MAX_REQUEST_BODY_BYTES)),
    );
    expect(accepted).toMatchObject({ _tag: "Right" });
    if (accepted._tag === "Right") expect(new TextDecoder().decode(accepted.right)).toBe("tiny");
  });

  it("keeps the expected limits", () => {
    expect(MAX_BODY_DRAIN_MS).toBe(5_000);
    expect(MAX_FORM_BODY_BYTES).toBe(262_144);
    expect(MAX_REQUEST_BODY_BYTES).toBe(8_388_608);
    expect(MAX_SNAPSHOT_BYTES).toBe(65_536);
  });
});
