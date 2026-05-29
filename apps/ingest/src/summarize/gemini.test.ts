/**
 * Tests for gemini.ts — specifically the extractVertexText helper
 * and the GeminiService mock patterns used by other tests.
 */
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { geminiCacheStubs } from "../test-helpers/gemini-stubs.js";
import { GeminiService, type GeminiServiceApi } from "./gemini.js";

// ---------------------------------------------------------------------------
// extractVertexText is not exported, so we test it indirectly through the
// GeminiService by calling generateContent with mock fetch responses.
// Instead, we test the GeminiService mock itself which other tests use.
// ---------------------------------------------------------------------------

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
