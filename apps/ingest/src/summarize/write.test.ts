/**
 * Tests for the write pass — verifies:
 * - Editorial output is decoded against WriteResponseSchema
 * - sourceLabel utility maps correctly
 */
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { NewsletterItem } from "../adapters/newsletter-item.js";
import type { RankedStory, StoryCluster } from "./types.js";

import { makeTestGeminiService } from "./gemini.test.js";
import { sourceLabel, writeEdition } from "./write.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeItem(overrides: Partial<NewsletterItem> = {}): NewsletterItem {
  return {
    category: "news",
    publishedAt: "2026-05-25T12:00:00Z",
    source: "pokebeach",
    summary: "Test summary",
    title: "Test Article",
    url: "https://example.com/article",
    ...overrides,
  };
}

const testClusters: StoryCluster[] = [
  {
    category: "tournament-results",
    id: "naic",
    itemIndices: [0, 1],
    signals: { recencyHours: 5, sourceCount: 2 },
    topic: "NAIC Results",
  },
  {
    category: "strategy",
    id: "deck-guide",
    itemIndices: [2],
    signals: { recencyHours: 12, sourceCount: 1 },
    topic: "Deck Guide",
  },
];

const testRanked: RankedStory[] = [
  { clusterId: "naic", rank: 1, reason: "Top story" },
  { clusterId: "deck-guide", rank: 2, reason: "Good content" },
];

const testItems: NewsletterItem[] = [
  makeItem({ source: "pokebeach", title: "NAIC Day 2", url: "https://pokebeach.com/naic" }),
  makeItem({ source: "reddit", title: "NAIC Discussion", url: "https://reddit.com/r/pkmntcg" }),
  makeItem({ source: "youtube", title: "Charizard ex Guide", url: "https://youtube.com/watch" }),
];

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("writeEdition", () => {
  it("should call Gemini Pro and decode response", async () => {
    const llmResponse = {
      generatedAt: "2026-05-25T12:00:00Z",
      id: "2026-05-25",
      intro: "Big week in Pokémon TCG!",
      sections: [
        {
          category: "tournament-results",
          emoji: "🏆",
          stories: [
            {
              blurb: "Charizard ex dominated the field at NAIC.",
              headline: "Charizard ex Sweeps NAIC",
              sources: [
                { label: "PokéBeach", title: "NAIC Day 2", url: "https://pokebeach.com/naic" },
              ],
            },
          ],
        },
      ],
    };

    const layer = makeTestGeminiService([llmResponse]);

    const result = await Effect.runPromise(
      writeEdition(testRanked, testClusters, testItems).pipe(Effect.provide(layer)),
    );

    expect(result.id).toBe("2026-05-25");
    expect(result.intro).toBe("Big week in Pokémon TCG!");
    expect(result.sections).toHaveLength(1);
    expect(result.sections[0].stories[0].headline).toBe("Charizard ex Sweeps NAIC");
  });

  it("should fail with GeminiParseError on invalid LLM response", async () => {
    const badResponse = { notAnEdition: true };
    const layer = makeTestGeminiService([badResponse]);

    const result = Effect.runPromise(
      writeEdition(testRanked, testClusters, testItems).pipe(Effect.provide(layer)),
    );

    await expect(result).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// sourceLabel
// ---------------------------------------------------------------------------

describe("sourceLabel", () => {
  it("should map known sources to display labels", () => {
    expect(sourceLabel("pokebeach")).toBe("PokéBeach");
    expect(sourceLabel("reddit")).toBe("r/pkmntcg");
    expect(sourceLabel("youtube")).toBe("YouTube");
    expect(sourceLabel("limitless")).toBe("Limitless TCG");
    expect(sourceLabel("pokemon.com")).toBe("Pokémon.com");
  });

  it("should return the raw source for unknown sources", () => {
    expect(sourceLabel("unknown-source")).toBe("unknown-source");
  });
});
