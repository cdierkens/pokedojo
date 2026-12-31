/**
 * Tests for the clustering pass — verifies:
 * - Empty items returns empty
 * - ≤3 items bypasses LLM
 * - LLM response is decoded and enriched with signals
 * - Orphan indices are collected into single-item clusters
 */
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { NewsletterItem } from "../adapters/newsletter-item.js";

import { geminiCacheStubs } from "../test-helpers/gemini-stubs.js";
import { clusterItems } from "./cluster.js";
import { GeminiService } from "./gemini.js";
import { makeTestGeminiService } from "./gemini.test.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeItem(overrides: Partial<NewsletterItem> = {}): NewsletterItem {
  return {
    category: "news",
    publishedAt: new Date().toISOString(),
    source: "pokebeach",
    summary: "Test summary",
    title: "Test Article",
    url: "https://example.com/article",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("clusterItems", () => {
  it("should return empty array for empty input", async () => {
    const layer = makeTestGeminiService([]);

    const result = await Effect.runPromise(
      clusterItems([]).pipe(Effect.provide(layer)),
    );

    expect(result).toEqual([]);
  });

  it("should bypass LLM for ≤3 items and create single-item clusters", async () => {
    const items = [
      makeItem({ category: "news", title: "Article 1" }),
      makeItem({ category: "strategy", title: "Article 2" }),
    ];
    const layer = makeTestGeminiService([]);

    const result = await Effect.runPromise(
      clusterItems(items).pipe(Effect.provide(layer)),
    );

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("single-0");
    expect(result[0].topic).toBe("Article 1");
    expect(result[0].category).toBe("news");
    expect(result[0].itemIndices).toEqual([0]);
    expect(result[1].id).toBe("single-1");
    expect(result[1].category).toBe("strategy");
  });

  it("should call LLM for >3 items and decode response", async () => {
    const items = [
      makeItem({ source: "pokebeach", title: "NAIC Results PokéBeach" }),
      makeItem({ source: "reddit", summary: "Score: 250. NAIC discussion", title: "NAIC Reddit" }),
      makeItem({ source: "youtube", title: "Deck Guide" }),
      makeItem({ source: "pokebeach", title: "New Set Reveals" }),
    ];

    const llmResponse = {
      clusters: [
        { category: "tournament-results", id: "naic-results", itemIndices: [0, 1], topic: "NAIC 2026" },
        { category: "strategy", id: "deck-guide", itemIndices: [2], topic: "Deck Building" },
        { category: "set-reveal", id: "new-cards", itemIndices: [3], topic: "New Set" },
      ],
    };

    const layer = makeTestGeminiService([llmResponse]);

    const result = await Effect.runPromise(
      clusterItems(items).pipe(Effect.provide(layer)),
    );

    expect(result).toHaveLength(3);
    expect(result[0].id).toBe("naic-results");
    expect(result[0].category).toBe("tournament-results");
    expect(result[0].itemIndices).toEqual([0, 1]);
    expect(result[0].signals.sourceCount).toBe(2);
    expect(result[0].signals.maxRedditScore).toBe(250);
  });

  it("should collect orphan items not assigned to any cluster", async () => {
    const items = [
      makeItem({ title: "Assigned" }),
      makeItem({ title: "Orphan 1" }),
      makeItem({ title: "Orphan 2" }),
      makeItem({ title: "Also Assigned" }),
    ];

    // LLM only assigns indices 0 and 3
    const llmResponse = {
      clusters: [
        { category: "news", id: "main-cluster", itemIndices: [0, 3], topic: "Main Story" },
      ],
    };

    const layer = makeTestGeminiService([llmResponse]);

    const result = await Effect.runPromise(
      clusterItems(items).pipe(Effect.provide(layer)),
    );

    expect(result).toHaveLength(3);
    expect(result[0].id).toBe("main-cluster");
    expect(result[1].id).toBe("orphan-1");
    expect(result[1].topic).toBe("Orphan 1");
    expect(result[2].id).toBe("orphan-2");
  });

  it("should fallback unknown categories to 'community'", async () => {
    const items = [
      makeItem({}),
      makeItem({}),
      makeItem({}),
      makeItem({}),
    ];

    const llmResponse = {
      clusters: [
        { category: "completely-made-up", id: "bad-cat", itemIndices: [0, 1, 2, 3], topic: "Test" },
      ],
    };

    const layer = makeTestGeminiService([llmResponse]);

    const result = await Effect.runPromise(
      clusterItems(items).pipe(Effect.provide(layer)),
    );

    expect(result[0].category).toBe("community");
  });

  it("should forbid grab-bag clusters that mix unrelated stories", async () => {
    let systemPrompt = "";
    const items = [
      makeItem({ title: "Top 5 Moments of 2026" }),
      makeItem({ title: "Weekly Japanese Tournament Result: Week 52" }),
      makeItem({ title: "My Local Challenge Report" }),
      makeItem({ title: "Valentine's Box Reveal" }),
    ];
    const service = {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed("{}"),
      generateJson: (options: { systemPrompt?: string }) => {
        systemPrompt = options.systemPrompt ?? "";
        return Effect.succeed({
          clusters: items.map((item, index) => ({
            category: "news",
            id: `item-${String(index)}`,
            itemIndices: [index],
            topic: item.title,
          })),
        });
      },
    };
    const layer = Layer.succeed(GeminiService, service);

    await Effect.runPromise(clusterItems(items).pipe(Effect.provide(layer)));

    expect(systemPrompt).toContain("Do NOT create grab-bag clusters");
    expect(systemPrompt).toContain("year-end");
    expect(systemPrompt).not.toContain("Group liberally");
  });

  it("should compute recencyHours signal", async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const items = [
      makeItem({ publishedAt: twoHoursAgo }),
      makeItem({ publishedAt: twoHoursAgo }),
      makeItem({ publishedAt: twoHoursAgo }),
    ];

    const layer = makeTestGeminiService([]);

    const result = await Effect.runPromise(
      clusterItems(items).pipe(Effect.provide(layer)),
    );

    // ≤3 items so bypasses LLM, but still computes signals
    expect(result[0].signals.recencyHours).toBe(2);
  });

  it("should omit recency when dates are unparseable", async () => {
    const items = [
      makeItem({ publishedAt: "" }),
      makeItem({ publishedAt: "" }),
    ];

    const layer = makeTestGeminiService([]);

    const result = await Effect.runPromise(
      clusterItems(items).pipe(Effect.provide(layer)),
    );

    expect(result[0].signals.recencyHours).toBeUndefined();
  });
});
