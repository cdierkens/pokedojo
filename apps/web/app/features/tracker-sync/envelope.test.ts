// @vitest-environment node
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { decodeDeckHint, decodeEnvelope, MAX_BODY_BYTES, MAX_BODY_DRAIN_MS, readCappedBody } from "./envelope";

const envelope = {
  appVersion: "1.4.0",
  log: "Setup\ncdierkens won the coin toss.\n",
  playerName: "cdierkens",
  savedAt: "2026-10-12T14:00:00Z",
  schemaVersion: 1,
};

const deck = {
  archetype: { cards: ["sharpedo", "toxtricity"], id: "limitless:354/1", label: "Sharpedo Toxtricity" },
  decklist: "Pokémon: 4\n\nTrainer: 4\n\nEnergy: 4\n\nTotal Cards: 12\n",
  format: "TEF-30C",
  identity: {
    catalogContextId: "catalog:tef-30c",
    catalogVersion: "2026-10-23",
    deckId: "sha256:deck",
    hashVersion: 1,
    listId: "sha256:list",
  },
  opponentArchetype: null,
};

const source = (text: string, headers: Record<string, string> = {}) => ({
  body: new Response(text).body,
  headers: new Headers(headers),
});

const decode = (value: unknown) =>
  Effect.runPromise(Effect.either(decodeEnvelope(typeof value === "string" ? value : JSON.stringify(value))));

describe("decodeEnvelope", () => {
  it("decodes a v1 envelope and converts savedAt to a Date", async () => {
    const result = await decode(envelope);
    expect(result).toMatchObject({
      _tag: "Right",
      right: { appVersion: "1.4.0", log: envelope.log, playerName: "cdierkens", schemaVersion: 1 },
    });
    if (result._tag === "Right") expect(result.right.savedAt.getTime()).toBe(Date.UTC(2026, 9, 12, 14));
  });

  it("ignores unknown properties and allows a missing playerName", async () => {
    const result = await decode({
      appVersion: envelope.appVersion,
      extra: true,
      log: envelope.log,
      savedAt: envelope.savedAt,
      schemaVersion: 1,
    });
    expect(result).toMatchObject({ _tag: "Right" });
    if (result._tag === "Right") expect(result.right.playerName).toBeUndefined();
  });

  it("decodes a valid deck hint onto the envelope", async () => {
    const result = await decode({ ...envelope, deck });
    expect(result).toMatchObject({ _tag: "Right", right: { deckHint: deck } });
  });

  it("still decodes the log when the deck hint is malformed", async () => {
    const result = await decode({ ...envelope, deck: { decklist: "only a decklist" } });
    expect(result).toMatchObject({ _tag: "Right", right: { deckHint: null } });
  });

  it("treats an explicit null deck as no hint", async () => {
    const result = await decode({ ...envelope, deck: null });
    expect(result).toMatchObject({ _tag: "Right", right: { deckHint: null } });
  });

  it.each([
    ["not-json", "{"],
    ["unsupported-version", { ...envelope, schemaVersion: 2 }],
    ["empty-log", { ...envelope, log: "  \r\n\t" }],
    ["schema", { log: "Setup", schemaVersion: 1 }],
    ["schema", { ...envelope, savedAt: "not a date" }],
    ["schema", [1, 2]],
  ])("rejects with reason %s", async (reason, value) => {
    expect(await decode(value)).toMatchObject({ _tag: "Left", left: { _tag: "EnvelopeError", reason } });
  });
});

describe("decodeDeckHint", () => {
  it("returns null when the tracker omitted the deck", async () => {
    expect(await Effect.runPromise(decodeDeckHint(undefined))).toBeNull();
  });

  it("decodes a valid deck hint", async () => {
    expect(await Effect.runPromise(decodeDeckHint(deck))).toEqual(deck);
  });

  it("ignores a malformed deck hint instead of failing the log", async () => {
    expect(await Effect.runPromise(decodeDeckHint({ decklist: "only a decklist" }))).toBeNull();
  });
});

describe("readCappedBody", () => {
  it("reads a body under the cap", async () => {
    expect(await Effect.runPromise(readCappedBody(source("héllo"), MAX_BODY_BYTES))).toBe("héllo");
  });

  it("rejects on Content-Length before reading", async () => {
    const result = await Effect.runPromise(
      Effect.either(readCappedBody(source("tiny", { "content-length": String(MAX_BODY_BYTES + 1) }), MAX_BODY_BYTES)),
    );
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "PayloadTooLargeError", limit: MAX_BODY_BYTES } });
  });

  it("rejects a stream that exceeds the cap despite a small Content-Length", async () => {
    const result = await Effect.runPromise(
      Effect.either(readCappedBody(source("x".repeat(MAX_BODY_BYTES + 1), { "content-length": "10" }), MAX_BODY_BYTES)),
    );
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "PayloadTooLargeError" } });
  });

  it("releases the stream without cancelling on streamed overflow", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      cancel() {
        cancelled = true;
      },
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(10)));
        controller.close();
      },
    });
    const result = await Effect.runPromise(Effect.either(readCappedBody({ body, headers: new Headers() }, 5)));
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "PayloadTooLargeError" } });
    expect(cancelled).toBe(false);
    expect(body.locked).toBe(false);
  });

  it("bounds declared-overflow drain at the deadline and keeps PayloadTooLargeError on drain read errors", async () => {
    let cancelled = false;
    const open = new ReadableStream<Uint8Array<ArrayBuffer>>({
      cancel() {
        cancelled = true;
      },
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(MAX_BODY_BYTES + 1)));
      },
    });
    const timeoutStarted = Date.now();
    const timedOut = await Effect.runPromise(
      Effect.either(
        readCappedBody({ body: open, headers: new Headers({ "content-length": String(MAX_BODY_BYTES + 1) }) }, MAX_BODY_BYTES, 20),
      ),
    );
    const timeoutElapsed = Date.now() - timeoutStarted;
    expect(timedOut).toMatchObject({ _tag: "Left", left: { _tag: "PayloadTooLargeError" } });
    expect(cancelled).toBe(true);
    expect(timeoutElapsed).toBeLessThan(1_000);

    let readCancelled = false;
    const failing = new ReadableStream<Uint8Array<ArrayBuffer>>({
      cancel() {
        readCancelled = true;
      },
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(MAX_BODY_BYTES + 1)));
        setTimeout(() => {
          controller.error(new Error("read failed"));
        }, 5);
      },
    });
    const readStarted = Date.now();
    const readFailed = await Effect.runPromise(
      Effect.either(
        readCappedBody({ body: failing, headers: new Headers({ "content-length": String(MAX_BODY_BYTES + 1) }) }, MAX_BODY_BYTES, 100),
      ),
    );
    const readElapsed = Date.now() - readStarted;
    expect(readFailed).toMatchObject({ _tag: "Left", left: { _tag: "PayloadTooLargeError" } });
    expect(readCancelled).toBe(false);
    expect(failing.locked).toBe(false);
    expect(readElapsed).toBeLessThan(90);
  });

  it("counts bytes, not characters", async () => {
    const result = await Effect.runPromise(Effect.either(readCappedBody(source("é".repeat(3)), 5)));
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "PayloadTooLargeError", limit: 5 } });
  });

  it("treats a missing body as not-json", async () => {
    const result = await Effect.runPromise(Effect.either(readCappedBody({ body: null, headers: new Headers() }, 10)));
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "EnvelopeError", reason: "not-json" } });
  });

  it("treats an unreadable body stream as not-json", async () => {
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) {
        controller.error(new Error("connection reset"));
      },
    });
    const result = await Effect.runPromise(Effect.either(readCappedBody({ body, headers: new Headers() }, 10)));
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "EnvelopeError", reason: "not-json" } });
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
      Effect.either(readCappedBody({ body, headers: new Headers({ "content-length": "Infinity" }) }, MAX_BODY_BYTES)),
    );
    expect(rejected).toMatchObject({ _tag: "Left", left: { _tag: "PayloadTooLargeError", limit: MAX_BODY_BYTES } });
    expect(pulls).toBe(3);
    expect(body.locked).toBe(false);

    const accepted = await Effect.runPromise(
      Effect.either(readCappedBody(source("tiny", { "content-length": "abc" }), MAX_BODY_BYTES)),
    );
    expect(accepted).toMatchObject({ _tag: "Right", right: "tiny" });
  });

  it("reads the body when Content-Length claims more bytes than the stream sends", async () => {
    const text = await Effect.runPromise(readCappedBody(source("tiny", { "content-length": "100" }), 100));
    expect(text).toBe("tiny");
  });

  it("caps at 256 KiB", () => {
    expect(MAX_BODY_BYTES).toBe(262_144);
    expect(MAX_BODY_DRAIN_MS).toBe(5_000);
  });
});
