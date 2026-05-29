import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { GeminiServiceApi } from "../../summarize/gemini.js";

import { GeminiApiError } from "../../summarize/gemini.js";
import { geminiCacheStubs } from "../../test-helpers/gemini-stubs.js";
import {
  ContextResolver,
  ContextResolverLive,
  DecklistNotFoundError,
  DecklistSource,
} from "../context-resolver.js";

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const mockDeckA = [
  { cardId: "46", count: 3, name: "Charizard ex", set: "sv03" },
  { cardId: "15", count: 4, name: "Rare Candy", set: "sv01" },
];

const mockDeckB = [
  { cardId: "89", count: 3, name: "Dragapult ex", set: "sv05" },
];

const mockLlm: GeminiServiceApi = {
  ...geminiCacheStubs,
  createContextCache: () => Effect.succeed("projects/test/locations/us-central1/cachedContents/abc123"),
  deleteContextCache: () => Effect.void,
  generateContent: () => Effect.succeed("text"),
  generateJson: () => Effect.succeed({}),
  generateWithCache: () => Effect.succeed("cached text"),
};

const successSource = Layer.succeed(DecklistSource, {
  fetchDecklists: () => Effect.succeed({ deckA: mockDeckA, deckB: mockDeckB }),
});

const notFoundSource = Layer.succeed(DecklistSource, {
  fetchDecklists: ({ player1, tournamentId }) =>
    Effect.fail(new DecklistNotFoundError({
      message: `Decklist not found for ${player1}`,
      player: player1,
      tournamentId,
    })),
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ContextResolver", () => {
  const testLayer = ContextResolverLive.pipe(Layer.provide(successSource));

  it("resolves context and returns cache name + decklists", async () => {
    const program = Effect.gen(function* () {
      const resolver = yield* ContextResolver;
      return yield* resolver.resolveContext({
        displayName: "test-match",
        llm: mockLlm,
        player1: "Alice",
        player2: "Bob",
        tournamentId: "t-123",
      });
    });

    const result = await Effect.runPromise(program.pipe(Effect.provide(testLayer)));

    expect(result.cacheName).toBe("projects/test/locations/us-central1/cachedContents/abc123");
    expect(result.decklistA.player).toBe("Alice");
    expect(result.decklistA.cards).toHaveLength(2);
    expect(result.decklistB.player).toBe("Bob");
    expect(result.decklistB.cards).toHaveLength(1);
  });

  it("fails with DecklistNotFoundError when source has no data", async () => {
    const failLayer = ContextResolverLive.pipe(Layer.provide(notFoundSource));

    const program = Effect.gen(function* () {
      const resolver = yield* ContextResolver;
      return yield* resolver.resolveContext({
        displayName: "test-match",
        llm: mockLlm,
        player1: "Unknown",
        player2: "Player",
        tournamentId: "t-999",
      });
    });

    const result = await Effect.runPromiseExit(program.pipe(Effect.provide(failLayer)));
    expect(result._tag).toBe("Failure");
  });

  it("fails with ContextCacheError when cache creation fails", async () => {
    const failingLlm: GeminiServiceApi = {
      ...mockLlm,
      createContextCache: () => Effect.fail(
        new GeminiApiError({ message: "quota exceeded" }),
      ),
    };

    const program = Effect.gen(function* () {
      const resolver = yield* ContextResolver;
      return yield* resolver.resolveContext({
        displayName: "test-match",
        llm: failingLlm,
        player1: "Alice",
        player2: "Bob",
        tournamentId: "t-123",
      });
    });

    const result = await Effect.runPromiseExit(program.pipe(Effect.provide(testLayer)));
    expect(result._tag).toBe("Failure");
  });

  it("cleanup deletes the context cache", async () => {
    let deletedName = "";
    const trackingLlm: GeminiServiceApi = {
      ...mockLlm,
      deleteContextCache: (opts) => {
        deletedName = opts.cacheName;
        return Effect.void;
      },
    };

    const program = Effect.gen(function* () {
      const resolver = yield* ContextResolver;
      return yield* resolver.cleanup({
        cacheName: "projects/test/cachedContents/to-delete",
        llm: trackingLlm,
      });
    });

    await Effect.runPromise(program.pipe(Effect.provide(testLayer)));
    expect(deletedName).toBe("projects/test/cachedContents/to-delete");
  });
});
