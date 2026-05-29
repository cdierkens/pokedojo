/**
 * TDD tests for makeContextGroundingHook — the concrete bridge between:
 * - Title parser (extracts player names)
 * - Tournament matcher (finds tournament ID)
 * - ContextResolver (fetches decklists, creates Vertex AI cache)
 */
import { Effect, Layer } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { GeminiServiceApi } from "../../summarize/gemini.js";

import { geminiCacheStubs } from "../../test-helpers/gemini-stubs.js";
import { makeContextGroundingHook } from "../context-grounding-hook.js";
import {
  ContextResolver,
  type ContextResolverApi,
  DecklistNotFoundError,
} from "../context-resolver.js";

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const fakeLlm: GeminiServiceApi = {
  ...geminiCacheStubs,
  generateContent: () => Effect.succeed("mocked"),
  generateJson: () => Effect.succeed({}),
};

const fakeResolverSuccess: ContextResolverApi = {
  cleanup: () => Effect.succeed(undefined),
  resolveContext: (opts) =>
    Effect.succeed({
      cacheName: `cache-for-${opts.player1}-vs-${opts.player2}`,
      decklistA: { cards: [], player: opts.player1 },
      decklistB: { cards: [], player: opts.player2 },
    }),
};

const fakeResolverLayer = (api: ContextResolverApi = fakeResolverSuccess) =>
  Layer.succeed(ContextResolver, ContextResolver.of(api));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("makeContextGroundingHook", () => {
  describe("resolve", () => {
    it("parses title, calls ContextResolver.resolveContext, returns cacheName", async () => {
      const resolveContext = vi.fn(fakeResolverSuccess.resolveContext);
      const layer = fakeResolverLayer({ ...fakeResolverSuccess, resolveContext });

      const program = Effect.gen(function* () {
        const hook = yield* makeContextGroundingHook();
        return yield* hook.resolve({
          displayName: "test/run-1/item-1",
          itemId: "HVAsRXDFn04",
          llm: fakeLlm,
          title: "Tord Reklev vs Andrew Hedrick | NAIC 2024 Finals",
        });
      });

      const cacheName = await Effect.runPromise(program.pipe(Effect.provide(layer)));

      expect(cacheName).toBe("cache-for-Tord Reklev-vs-Andrew Hedrick");
      expect(resolveContext).toHaveBeenCalledWith(
        expect.objectContaining({
          player1: "Tord Reklev",
          player2: "Andrew Hedrick",
        }),
      );
    });

    it("fails with Error when title cannot be parsed (no vs separator)", async () => {
      const layer = fakeResolverLayer();

      const program = Effect.gen(function* () {
        const hook = yield* makeContextGroundingHook();
        return yield* hook.resolve({
          displayName: "test/run-1/item-1",
          itemId: "HVAsRXDFn04",
          llm: fakeLlm,
          title: "2024 NAIC Day 1 Stream",
        });
      });

      const exit = await Effect.runPromiseExit(program.pipe(Effect.provide(layer)));
      expect(exit._tag).toBe("Failure");
    });

    it("passes displayName and llm through to ContextResolver", async () => {
      const resolveContext = vi.fn(fakeResolverSuccess.resolveContext);
      const layer = fakeResolverLayer({ ...fakeResolverSuccess, resolveContext });

      const program = Effect.gen(function* () {
        const hook = yield* makeContextGroundingHook();
        return yield* hook.resolve({
          displayName: "decision-trainer/run-xyz/video-abc",
          itemId: "HVAsRXDFn04",
          llm: fakeLlm,
          title: "Player A vs Player B | Event 2024",
        });
      });

      await Effect.runPromise(program.pipe(Effect.provide(layer)));

      expect(resolveContext).toHaveBeenCalledWith(
        expect.objectContaining({
          displayName: "decision-trainer/run-xyz/video-abc",
          llm: fakeLlm,
        }),
      );
    });

    it("propagates ContextResolver errors as Error", async () => {
      const failingResolver: ContextResolverApi = {
        cleanup: () => Effect.succeed(undefined),
        resolveContext: () =>
          Effect.fail(new DecklistNotFoundError({
            message: "No decklists found for players",
          })),
      };
      const layer = fakeResolverLayer(failingResolver);

      const program = Effect.gen(function* () {
        const hook = yield* makeContextGroundingHook();
        return yield* hook.resolve({
          displayName: "test/run-1/item-1",
          itemId: "HVAsRXDFn04",
          llm: fakeLlm,
          title: "Unknown Player vs Another Player | Event 2024",
        });
      });

      const exit = await Effect.runPromiseExit(program.pipe(Effect.provide(layer)));
      expect(exit._tag).toBe("Failure");
    });
  });

  describe("cleanup", () => {
    it("delegates to ContextResolver.cleanup with cacheName and llm", async () => {
      const cleanup = vi.fn(() => Effect.succeed(undefined));
      const layer = fakeResolverLayer({ ...fakeResolverSuccess, cleanup });

      const program = Effect.gen(function* () {
        const hook = yield* makeContextGroundingHook();
        // Must resolve first to capture llm reference
        yield* hook.resolve({
          displayName: "test/run-1/item-1",
          itemId: "HVAsRXDFn04",
          llm: fakeLlm,
          title: "Player A vs Player B | Event 2024",
        });
        return yield* hook.cleanup("cache-to-delete");
      });

      await Effect.runPromise(program.pipe(Effect.provide(layer)));

      expect(cleanup).toHaveBeenCalledWith(
        expect.objectContaining({ cacheName: "cache-to-delete", llm: fakeLlm }),
      );
    });

    it("skips cleanup gracefully when resolve was never called", async () => {
      const cleanup = vi.fn(() => Effect.succeed(undefined));
      const layer = fakeResolverLayer({ ...fakeResolverSuccess, cleanup });

      const program = Effect.gen(function* () {
        const hook = yield* makeContextGroundingHook();
        // Call cleanup WITHOUT a prior resolve — should not throw
        return yield* hook.cleanup("orphan-cache");
      });

      await Effect.runPromise(program.pipe(Effect.provide(layer)));

      // Resolver cleanup should NOT be called since no LLM was captured
      expect(cleanup).not.toHaveBeenCalled();
    });
  });
});
