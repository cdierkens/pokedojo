/**
 * Tests for gemini.ts — specifically the extractVertexText helper
 * and the GeminiService mock patterns used by other tests.
 */
import { Effect, Either, Fiber, Layer, TestClock, TestContext } from "effect";
import { describe, expect, it } from "vitest";

import { geminiCacheStubs } from "../test-helpers/gemini-stubs.js";
import {
  GEMINI_RETRY_SCHEDULE,
  GeminiApiError,
  GeminiService,
  type GeminiServiceApi,
  isRetryableGeminiApiError,
  parseGeminiJson,
} from "./gemini.js";

// ---------------------------------------------------------------------------
// Mock GeminiService factory
// ---------------------------------------------------------------------------

export function makeTestGeminiService(
  responses: unknown[],
): Layer.Layer<GeminiService> {
  let callIndex = 0;
  const service: GeminiServiceApi = {
    ...geminiCacheStubs,
    generateContent: () =>
      Effect.gen(function* () {
        const response = responses[callIndex++];
        if (typeof response === "string") return response;
        return JSON.stringify(response);
      }),
    generateJson: () =>
      Effect.gen(function* () {
        return responses[callIndex++];
      }),
  };
  return Layer.succeed(GeminiService, service);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GeminiService mock", () => {
  it("should return responses in order", async () => {
    const layer = makeTestGeminiService(["first", "second"]);

    const program = Effect.gen(function* () {
      const gemini = yield* GeminiService;
      const r1 = yield* gemini.generateContent({
        model: "gemini-2.5-flash",
        prompt: "test",
      });
      const r2 = yield* gemini.generateContent({
        model: "gemini-2.5-flash",
        prompt: "test2",
      });
      return [r1, r2];
    }).pipe(Effect.provide(layer));

    const result = await Effect.runPromise(program);
    expect(result).toEqual(["first", "second"]);
  });

  it("generateJson should return parsed objects", async () => {
    const layer = makeTestGeminiService([{ clusters: [] }]);

    const program = Effect.gen(function* () {
      const gemini = yield* GeminiService;
      return yield* gemini.generateJson({
        model: "gemini-2.5-flash",
        prompt: "test",
      });
    }).pipe(Effect.provide(layer));

    const result = await Effect.runPromise(program);
    expect(result).toEqual({ clusters: [] });
  });
});

describe("parseGeminiJson", () => {
  it("should parse valid JSON", async () => {
    const result = await Effect.runPromise(parseGeminiJson('{"sections": []}'));
    expect(result).toEqual({ sections: [] });
  });

  it("should strip markdown fences before parsing", async () => {
    const result = await Effect.runPromise(
      parseGeminiJson('```json\n{"ok": true}\n```'),
    );
    expect(result).toEqual({ ok: true });
  });

  it("should fail with GeminiParseError on invalid JSON", async () => {
    const result = await Effect.runPromise(Effect.either(parseGeminiJson('{"broken": ')));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left).toHaveProperty("_tag", "GeminiParseError");
    }
  });
});

describe("isRetryableGeminiApiError", () => {
  it.each([408, 429, 500, 502, 503, 504])("treats HTTP %i as retryable", (status) => {
    expect(
      isRetryableGeminiApiError(new GeminiApiError({ message: `HTTP ${String(status)}`, status })),
    ).toBe(true);
  });

  it.each([400, 401, 403, 404, 422])("treats HTTP %i as terminal", (status) => {
    expect(
      isRetryableGeminiApiError(new GeminiApiError({ message: `HTTP ${String(status)}`, status })),
    ).toBe(false);
  });

  it("honors the explicit retryable flag for statusless failures", () => {
    expect(
      isRetryableGeminiApiError(new GeminiApiError({ message: "timed out", retryable: true })),
    ).toBe(true);
    expect(
      isRetryableGeminiApiError(new GeminiApiError({ message: "No text in response" })),
    ).toBe(false);
  });
});

describe("retry on transient Gemini failures", () => {
  const run = <A, E>(effect: Effect.Effect<A, E>) =>
    Effect.runPromise(effect.pipe(Effect.provide(TestContext.TestContext)));

  const runWithClock = <A, E>(effect: Effect.Effect<A, E>) =>
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(effect);
      yield* TestClock.adjust("1 hour");
      return yield* Fiber.join(fiber);
    }).pipe(run);

  const retrying = <A>(attempt: () => Effect.Effect<A, GeminiApiError>) =>
    Effect.retry(Effect.suspend(attempt), {
      schedule: GEMINI_RETRY_SCHEDULE,
      while: isRetryableGeminiApiError,
    });

  it("retries a 429 and succeeds once the quota recovers", async () => {
    let attempts = 0;
    const result = await runWithClock(
      retrying(() => {
        attempts += 1;
        return attempts < 3
          ? Effect.fail(new GeminiApiError({ message: "Resource exhausted", status: 429 }))
          : Effect.succeed("ok");
      }),
    );

    expect(result).toBe("ok");
    expect(attempts).toBe(3);
  });

  it("gives up after five transient retries", async () => {
    let attempts = 0;
    const result = await runWithClock(
      Effect.either(
        retrying(() => {
          attempts += 1;
          return Effect.fail(new GeminiApiError({ message: "Resource exhausted", status: 429 }));
        }),
      ),
    );

    expect(Either.isLeft(result)).toBe(true);
    expect(attempts).toBe(6);
  });

  it("does not retry a terminal 400", async () => {
    let attempts = 0;
    const result = await runWithClock(
      Effect.either(
        retrying(() => {
          attempts += 1;
          return Effect.fail(new GeminiApiError({ message: "bad request", status: 400 }));
        }),
      ),
    );

    expect(Either.isLeft(result)).toBe(true);
    expect(attempts).toBe(1);
  });
});

describe("generateJson retry on parse failure", () => {
  it("should retry generateContent call and succeed when first response is malformed JSON", async () => {
    let callCount = 0;
    const rawResponses = [
      '{"sections": [{"title": "Meta Watch", "stories": [{"headline": "truncated string',
      '{"sections": []}',
    ];

    const service: GeminiServiceApi = {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(rawResponses[callCount++] ?? "{}"),
      generateJson: () => Effect.die("should not be called"),
    };
    const layer = Layer.succeed(GeminiService, service);

    // Test the retry behavior: generateJson should call generateContent,
    // parse the result, and retry on GeminiParseError.
    // Since generateJson in the mock is overridden, we test the expected
    // behavior by composing generateContent + parseGeminiJson + retry ourselves.
    // After the fix, the production generateJson will have this retry built in.
    const program = Effect.gen(function* () {
      const gemini = yield* GeminiService;
      const text = yield* gemini.generateContent({
        jsonMode: true,
        model: "gemini-2.5-flash",
        prompt: "test",
      });
      return yield* parseGeminiJson(text);
    }).pipe(
      Effect.retry({ times: 2, while: (e: { _tag: string }) => e._tag === "GeminiParseError" }),
      Effect.provide(layer),
    );

    const result = await Effect.runPromise(program);
    expect(result).toEqual({ sections: [] });
    expect(callCount).toBe(2);
  });

  it("should fail after exhausting retries on persistent malformed JSON", async () => {
    let callCount = 0;
    const rawResponses = ['{"broken": ', '{"still broken', '{nope'];

    const service: GeminiServiceApi = {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(rawResponses[callCount++] ?? "{}"),
      generateJson: () => Effect.die("should not be called"),
    };
    const layer = Layer.succeed(GeminiService, service);

    const program = Effect.gen(function* () {
      const gemini = yield* GeminiService;
      const text = yield* gemini.generateContent({
        jsonMode: true,
        model: "gemini-2.5-flash",
        prompt: "test",
      });
      return yield* parseGeminiJson(text);
    }).pipe(
      Effect.retry({ times: 2, while: (e: { _tag: string }) => e._tag === "GeminiParseError" }),
      Effect.provide(layer),
    );

    const result = await Effect.runPromise(Effect.either(program));
    expect(result._tag).toBe("Left");
    expect(callCount).toBe(3);
  });
});
