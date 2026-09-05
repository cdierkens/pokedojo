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
import { selectTopSources, sourceLabel, writeEdition } from "./write.js";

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
      intro: "Big week in Pokémon TCG!",
      sections: [
        {
          category: "tournament-results",
          emoji: "🏆",
          stories: [
            {
              blurb: "Charizard ex dominated the field at NAIC.",
              clusterId: "naic",
              headline: "Charizard ex Sweeps NAIC",
            },
          ],
        },
      ],
    };

    const sourceSelectResponse = {
      picks: [
        {
          clusterId: "naic",
          sources: [
            { reason: "detailed article coverage", url: "https://pokebeach.com/naic" },
            { reason: "community discussion", url: "https://reddit.com/r/pkmntcg" },
          ],
        },
      ],
    };

    const layer = makeTestGeminiService([llmResponse, sourceSelectResponse]);

    const result = await Effect.runPromise(
      writeEdition(testRanked, testClusters, testItems).pipe(Effect.provide(layer)),
    );

    expect(result.id).toBe(new Date().toISOString().slice(0, 10));
    expect(result.generatedAt).toBeDefined();
    expect(result.intro).toBe("Big week in Pokémon TCG!");
    expect(result.sections).toHaveLength(1);
    expect(result.sections[0].stories[0].headline).toBe("Charizard ex Sweeps NAIC");
    expect(result.sections[0].stories[0].sources).toHaveLength(2);
    expect(result.sections[0].stories[0].sources[0].label).toBe("PokéBeach");
    expect(result.sections[0].stories[0].sources[1].label).toBe("r/pkmntcg");
  });

  it("should compute id and generatedAt in code, ignoring LLM-provided dates", async () => {
    const llmResponse = {
      generatedAt: "1999-01-01T00:00:00Z",
      id: "1999-01-01",
      intro: "Big week in Pokémon TCG!",
      sections: [
        {
          category: "tournament-results",
          emoji: "🏆",
          stories: [
            {
              blurb: "Charizard ex dominated the field at NAIC.",
              clusterId: "naic",
              headline: "Charizard ex Sweeps NAIC",
            },
          ],
        },
      ],
    };

    const sourceSelectResponse = { picks: [] };

    const layer = makeTestGeminiService([llmResponse, sourceSelectResponse]);

    const before = Date.now();
    const result = await Effect.runPromise(
      writeEdition(testRanked, testClusters, testItems).pipe(Effect.provide(layer)),
    );
    const after = Date.now();

    expect(result.id).toBe(new Date().toISOString().slice(0, 10));
    const generatedAtMs = new Date(result.generatedAt).getTime();
    expect(generatedAtMs).toBeGreaterThanOrEqual(before - 1000);
    expect(generatedAtMs).toBeLessThanOrEqual(after + 1000);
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

// ---------------------------------------------------------------------------
// selectTopSources
// ---------------------------------------------------------------------------

describe("selectTopSources", () => {
  const clusterItems: NewsletterItem[] = [
    makeItem({ source: "pokebeach", sourceLabel: "PokéBeach", title: "NAIC Day 2", url: "https://pokebeach.com/naic" }),
    makeItem({ source: "youtube", sourceLabel: "TrickyGym (YouTube)", title: "NAIC Guide", url: "https://youtube.com/watch?v=abc" }),
    makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "NAIC Thread", url: "https://reddit.com/r/pkmntcg/naic" }),
    makeItem({ source: "youtube", sourceLabel: "Celio's Network (YouTube)", title: "Deck Tech", url: "https://youtube.com/watch?v=xyz" }),
  ];

  it("should select sources matching LLM-ranked URLs (capped at 5)", () => {
    const llmRanked = [
      { reason: "Best recap", url: "https://youtube.com/watch?v=abc" },
      { reason: "Data source", url: "https://pokebeach.com/naic" },
      { reason: "Discussion", url: "https://reddit.com/r/pkmntcg/naic" },
      { reason: "Extra", url: "https://youtube.com/watch?v=xyz" },
    ];

    const result = selectTopSources(llmRanked, clusterItems);

    expect(result).toHaveLength(4); // only 4 items in cluster
    expect(result[0].url).toBe("https://youtube.com/watch?v=abc");
    expect(result[1].url).toBe("https://pokebeach.com/naic");
    expect(result[2].url).toBe("https://reddit.com/r/pkmntcg/naic");
  });

  it("should fall back to diverse sources when LLM picks don't match", () => {
    const llmRanked = [
      { reason: "Not real", url: "https://example.com/fake" },
      { reason: "Also fake", url: "https://example.com/fake2" },
    ];

    const result = selectTopSources(llmRanked, clusterItems);

    expect(result).toHaveLength(4); // all 4 items returned (under cap of 5)
    expect(result[0].url).toBe("https://pokebeach.com/naic");
  });

  it("should handle empty LLM ranked list (returns fallback)", () => {
    const result = selectTopSources([], clusterItems);

    expect(result).toHaveLength(4); // all 4 items (under cap of 5)
  });

  it("should handle undefined LLM ranked list (returns fallback)", () => {
    const result = selectTopSources(undefined, clusterItems);

    expect(result).toHaveLength(4); // all 4 items (under cap of 5)
  });

  it("should not exceed available items when cluster has fewer than 3", () => {
    const fewItems: NewsletterItem[] = [
      makeItem({ source: "pokebeach", title: "Solo", url: "https://pokebeach.com/solo" }),
    ];

    const result = selectTopSources(undefined, fewItems);

    expect(result).toHaveLength(1);
    expect(result[0].url).toBe("https://pokebeach.com/solo");
  });

  it("should enforce platform diversity even when LLM picks are all same platform", () => {
    const mixedCluster: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "AzulGG (YouTube)", title: "Prague Top 16", url: "https://youtube.com/watch?v=aaa" }),
      makeItem({ source: "youtube", sourceLabel: "TrickyGym (YouTube)", title: "Meta Recap", url: "https://youtube.com/watch?v=bbb" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Hammer vs Catcher debate", url: "https://reddit.com/r/pkmntcg/comments/xyz" }),
      makeItem({ source: "youtube", sourceLabel: "OmniPoke (YouTube)", title: "Tier List", url: "https://youtube.com/watch?v=ccc" }),
      makeItem({ source: "limitless", sourceLabel: "Limitless TCG", title: "Tournament Results", url: "https://limitlesstcg.com/tournaments/536" }),
    ];

    // LLM picked 3 YouTube links
    const llmRanked = [
      { reason: "Best video", url: "https://youtube.com/watch?v=aaa" },
      { reason: "Good recap", url: "https://youtube.com/watch?v=bbb" },
      { reason: "Great list", url: "https://youtube.com/watch?v=ccc" },
    ];

    const result = selectTopSources(llmRanked, mixedCluster);

    expect(result).toHaveLength(5); // all 5 items returned (at cap of 5)
    // Should still include diverse platforms
    const platforms = result.map((r) => {
      if (r.url.includes("youtube")) return "youtube";
      if (r.url.includes("reddit")) return "reddit";
      if (r.url.includes("limitless")) return "limitless";
      return "other";
    });
    expect(new Set(platforms).size).toBe(3); // all different platforms represented
    expect(platforms).toContain("youtube");
    expect(platforms).toContain("reddit");
    expect(platforms).toContain("limitless");
  });

  it("should place pinned URLs first, in the order given", () => {
    const mixedCluster: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "YouTube", title: "Video A", url: "https://youtube.com/watch?v=aaa" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Discussion", url: "https://reddit.com/r/pkmntcg/xyz" }),
      makeItem({ source: "pokebeach", sourceLabel: "PokéBeach", title: "Article", url: "https://pokebeach.com/x" }),
      makeItem({ source: "limitless", sourceLabel: "Limitless", title: "Standings", url: "https://limitlesstcg.com/x" }),
    ];

    // Pin the reddit URL — it should come first even though youtube is first in the cluster
    const result = selectTopSources(undefined, mixedCluster, ["https://reddit.com/r/pkmntcg/xyz"]);

    expect(result[0].url).toBe("https://reddit.com/r/pkmntcg/xyz");
    expect(result).toHaveLength(4);
  });

  it("should preserve pinned URL ordering across multiple highlights", () => {
    const mixedCluster: NewsletterItem[] = [
      makeItem({ source: "youtube", title: "A", url: "https://youtube.com/a" }),
      makeItem({ source: "reddit", title: "B", url: "https://reddit.com/b" }),
      makeItem({ source: "pokebeach", title: "C", url: "https://pokebeach.com/c" }),
    ];

    const result = selectTopSources(
      undefined,
      mixedCluster,
      ["https://pokebeach.com/c", "https://reddit.com/b"],
    );

    expect(result[0].url).toBe("https://pokebeach.com/c");
    expect(result[1].url).toBe("https://reddit.com/b");
  });

  it("should silently drop pinned URLs that don't match cluster items", () => {
    const mixedCluster: NewsletterItem[] = [
      makeItem({ source: "youtube", title: "A", url: "https://youtube.com/a" }),
      makeItem({ source: "reddit", title: "B", url: "https://reddit.com/b" }),
    ];

    const result = selectTopSources(undefined, mixedCluster, ["https://example.com/ghost"]);

    expect(result).toHaveLength(2);
    expect(result[0].url).toBe("https://youtube.com/a");
  });

  it("should allow duplicate platforms when no alternatives exist", () => {
    const youtubeOnly: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Vid 1", url: "https://youtube.com/watch?v=111" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Vid 2", url: "https://youtube.com/watch?v=222" }),
      makeItem({ source: "youtube", sourceLabel: "Creator C (YouTube)", title: "Vid 3", url: "https://youtube.com/watch?v=333" }),
    ];

    const result = selectTopSources(undefined, youtubeOnly);

    expect(result).toHaveLength(3);
    // All YouTube is fine when that's all that's available
    expect(result[0].url).toBe("https://youtube.com/watch?v=111");
    expect(result[1].url).toBe("https://youtube.com/watch?v=222");
    expect(result[2].url).toBe("https://youtube.com/watch?v=333");
  });
});
