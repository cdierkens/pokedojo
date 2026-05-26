/**
 * Tests for the ranking pass — verifies:
 * - ≤7 clusters bypass LLM (all included)
 * - LLM response is decoded and validated
 * - Invalid cluster IDs are filtered out
 * - Auto-fill logic kicks in when LLM returns too few
 * - Output is capped at MAX_STORIES
 */
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { StoryCluster } from "./types.js";

import { makeTestGeminiService } from "./gemini.test.js";
import { rankClusters } from "./rank.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeCluster(id: string, overrides: Partial<StoryCluster> = {}): StoryCluster {
  return {
    category: "news",
    id,
    itemIndices: [0],
    signals: { recencyHours: 1, sourceCount: 1 },
    topic: `Topic ${id}`,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("rankClusters", () => {
  it("should return all clusters when ≤7 (bypass LLM)", async () => {
    const clusters = [
      makeCluster("a"),
      makeCluster("b"),
      makeCluster("c"),
    ];
    const layer = makeTestGeminiService([]);

    const result = await Effect.runPromise(
      rankClusters(clusters).pipe(Effect.provide(layer)),
    );

    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({
      clusterId: "a",
      rank: 1,
      reason: "Included (total clusters within limit)",
    });
    expect(result[2].rank).toBe(3);
  });

  it("should return all 7 clusters without calling LLM", async () => {
    const clusters = Array.from({ length: 7 }, (_, i) => makeCluster(`c${i}`));
    const layer = makeTestGeminiService([]);

    const result = await Effect.runPromise(
      rankClusters(clusters).pipe(Effect.provide(layer)),
    );

    expect(result).toHaveLength(7);
  });

  it("should call LLM when >7 clusters", async () => {
    const clusters = Array.from({ length: 10 }, (_, i) =>
      makeCluster(`c${i}`, { signals: { recencyHours: i, sourceCount: 10 - i } }),
    );

    const llmResponse = {
      selected: [
        { clusterId: "c0", rank: 1, reason: "Top story" },
        { clusterId: "c1", rank: 2, reason: "Important" },
        { clusterId: "c2", rank: 3, reason: "Trending" },
        { clusterId: "c3", rank: 4, reason: "Popular" },
        { clusterId: "c4", rank: 5, reason: "Notable" },
        { clusterId: "c5", rank: 6, reason: "Interesting" },
      ],
    };

    const layer = makeTestGeminiService([llmResponse]);

    const result = await Effect.runPromise(
      rankClusters(clusters).pipe(Effect.provide(layer)),
    );

    expect(result).toHaveLength(6);
    expect(result[0].clusterId).toBe("c0");
  });

  it("should filter out invalid cluster IDs from LLM response", async () => {
    const clusters = Array.from({ length: 8 }, (_, i) => makeCluster(`c${i}`));

    const llmResponse = {
      selected: [
        { clusterId: "c0", rank: 1, reason: "Valid" },
        { clusterId: "nonexistent", rank: 2, reason: "Invalid" },
        { clusterId: "c2", rank: 3, reason: "Valid" },
        { clusterId: "c3", rank: 4, reason: "Valid" },
        { clusterId: "c4", rank: 5, reason: "Valid" },
        { clusterId: "also-fake", rank: 6, reason: "Invalid" },
      ],
    };

    const layer = makeTestGeminiService([llmResponse]);

    const result = await Effect.runPromise(
      rankClusters(clusters).pipe(Effect.provide(layer)),
    );

    // 4 valid + 1 auto-filled = 5 (MIN_STORIES)
    expect(result).toHaveLength(5);
    expect(result.every((r) => r.clusterId.startsWith("c"))).toBe(true);
  });

  it("should auto-fill when LLM returns fewer than MIN_STORIES (5)", async () => {
    const clusters = Array.from({ length: 9 }, (_, i) =>
      makeCluster(`c${i}`, { signals: { recencyHours: 1, sourceCount: 9 - i } }),
    );

    // LLM only picks 3
    const llmResponse = {
      selected: [
        { clusterId: "c0", rank: 1, reason: "Top" },
        { clusterId: "c1", rank: 2, reason: "Second" },
        { clusterId: "c2", rank: 3, reason: "Third" },
      ],
    };

    const layer = makeTestGeminiService([llmResponse]);

    const result = await Effect.runPromise(
      rankClusters(clusters).pipe(Effect.provide(layer)),
    );

    expect(result).toHaveLength(5);
    // Auto-filled entries get explicit reason
    expect(result[3].reason).toBe("Auto-filled to meet minimum story count");
    expect(result[4].reason).toBe("Auto-filled to meet minimum story count");
  });

  it("should cap output at MAX_STORIES (7)", async () => {
    const clusters = Array.from({ length: 12 }, (_, i) => makeCluster(`c${i}`));

    // LLM picks 10 (too many)
    const llmResponse = {
      selected: Array.from({ length: 10 }, (_, i) => ({
        clusterId: `c${i}`,
        rank: i + 1,
        reason: "Picked",
      })),
    };

    const layer = makeTestGeminiService([llmResponse]);

    const result = await Effect.runPromise(
      rankClusters(clusters).pipe(Effect.provide(layer)),
    );

    expect(result).toHaveLength(7);
  });
});
