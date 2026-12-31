/**
 * Tests for the write pass — verifies:
 * - Editorial output is decoded against WriteResponseSchema
 * - sourceLabel utility maps correctly
 */
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { NewsletterItem } from "../adapters/newsletter-item.js";
import type { NewsletterEdition, RankedStory, StoryCluster } from "./types.js";

import { makeTestGeminiService } from "./gemini.test.js";
import {
  selectSourcesForEdition,
  selectTopSources,
  sourceLabel,
  sourceMixErrorForEdition,
  validateEditionOrFail,
  validateEditionSourceMix,
  writeEdition,
} from "./write.js";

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

// ---------------------------------------------------------------------------
// Edition-level source mix enforcement
// ---------------------------------------------------------------------------

describe("selectSourcesForEdition", () => {
  it("caps a YouTube-heavy pool at 40% and keeps written sources", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video A", url: "https://youtube.com/watch?v=a" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Video B", url: "https://youtube.com/watch?v=b" }),
      makeItem({ source: "youtube", sourceLabel: "Creator C (YouTube)", title: "Video C", url: "https://youtube.com/watch?v=c" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "Guide", url: "https://tcgplayer.com/content/guide" }),
    ];

    const result = selectSourcesForEdition([
      {
        clusterId: "story-1",
        items,
        llmRanked: items.slice(0, 3).map((item) => ({ reason: "LLM pick", url: item.url })),
        pinnedUrls: [],
      },
    ]);

    const sources = result.stories[0]?.sources ?? [];
    expect(sources.length).toBeLessThan(5);
    const youtubeCount = sources.filter((source) => source.url.includes("youtube.com")).length;
    expect(youtubeCount * 5).toBeLessThanOrEqual(sources.length * 2);
    expect(sources.some((source) => source.label === "TCGPlayer")).toBe(true);
    expect(sources.some((source) => source.label === "r/pkmntcg")).toBe(true);
    expect(result.allowedOverage.youtube).toBe(false);
  });

  it("prefers an underrepresented boosted written source", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video", url: "https://youtube.com/watch?v=a" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
      makeItem({ source: "pokebeach", sourceLabel: "PokéBeach", title: "PokéBeach", url: "https://pokebeach.com/x" }),
      makeItem({ source: "pokegym", sourceLabel: "PokeGym", title: "PokeGym", url: "https://pokegym.net/x" }),
      makeItem({ source: "rss", sourceLabel: "RSS", title: "RSS", url: "https://example.substack.com/x" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "Guide", url: "https://tcgplayer.com/content/guide" }),
    ];

    const result = selectSourcesForEdition([
      {
        clusterId: "story-1",
        items,
        llmRanked: items.slice(0, 5).map((item) => ({ reason: "LLM pick", url: item.url })),
        pinnedUrls: [],
      },
    ]);

    const sources = result.stories[0]?.sources ?? [];
    expect(sources.some((source) => source.label === "TCGPlayer")).toBe(true);
  });

  it("preserves pinned highlights in order and counts them toward the cap", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Pinned", url: "https://youtube.com/watch?v=pinned" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Video B", url: "https://youtube.com/watch?v=b" }),
      makeItem({ source: "youtube", sourceLabel: "Creator C (YouTube)", title: "Video C", url: "https://youtube.com/watch?v=c" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "Guide", url: "https://tcgplayer.com/x" }),
    ];

    const result = selectSourcesForEdition([
      {
        clusterId: "story-1",
        items,
        llmRanked: items.slice(1).map((item) => ({ reason: "LLM pick", url: item.url })),
        pinnedUrls: ["https://youtube.com/watch?v=pinned"],
      },
    ]);

    const sources = result.stories[0]?.sources ?? [];
    expect(sources[0]?.url).toBe("https://youtube.com/watch?v=pinned");
    const youtubeCount = sources.filter((source) => source.url.includes("youtube.com")).length;
    expect(youtubeCount * 5).toBeLessThanOrEqual(sources.length * 2);
    expect(sources.some((source) => source.label === "TCGPlayer")).toBe(true);
    expect(sources.some((source) => source.label === "r/pkmntcg")).toBe(true);
  });

  it("preserves pinned highlights even when pins alone exceed the cap", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Pinned 1", url: "https://youtube.com/watch?v=1" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Pinned 2", url: "https://youtube.com/watch?v=2" }),
      makeItem({ source: "youtube", sourceLabel: "Creator C (YouTube)", title: "Pinned 3", url: "https://youtube.com/watch?v=3" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
    ];

    const result = selectSourcesForEdition([
      {
        clusterId: "story-1",
        items,
        llmRanked: undefined,
        pinnedUrls: [
          "https://youtube.com/watch?v=1",
          "https://youtube.com/watch?v=2",
          "https://youtube.com/watch?v=3",
        ],
      },
    ]);

    const sources = result.stories[0]?.sources ?? [];
    expect(sources.slice(0, 3).map((source) => source.url)).toEqual([
      "https://youtube.com/watch?v=1",
      "https://youtube.com/watch?v=2",
      "https://youtube.com/watch?v=3",
    ]);
    expect(result.allowedOverage.youtube).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it("allows a YouTube-only pool with a warning instead of failing", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video A", url: "https://youtube.com/watch?v=a" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Video B", url: "https://youtube.com/watch?v=b" }),
      makeItem({ source: "youtube", sourceLabel: "Creator C (YouTube)", title: "Video C", url: "https://youtube.com/watch?v=c" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    expect(result.stories[0]?.sources).toHaveLength(3);
    expect(result.allowedOverage.youtube).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it("enforces the creator limit across stories including pinned highlights", () => {
    const story1Items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Pinned A", url: "https://youtube.com/watch?v=pin" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread 1", url: "https://reddit.com/1" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "Guide 1", url: "https://tcgplayer.com/1" }),
    ];
    const story2Items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video A2", url: "https://youtube.com/watch?v=a2" }),
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video A3", url: "https://youtube.com/watch?v=a3" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Video B", url: "https://youtube.com/watch?v=b" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Video B2", url: "https://youtube.com/watch?v=b2" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "Guide 2", url: "https://tcgplayer.com/2" }),
      makeItem({ source: "pokebeach", sourceLabel: "PokéBeach", title: "Article", url: "https://pokebeach.com/2" }),
    ];

    const result = selectSourcesForEdition([
      {
        clusterId: "story-1",
        items: story1Items,
        llmRanked: undefined,
        pinnedUrls: ["https://youtube.com/watch?v=pin"],
      },
      {
        clusterId: "story-2",
        items: story2Items,
        llmRanked: story2Items.slice(0, 3).map((item) => ({ reason: "LLM pick", url: item.url })),
        pinnedUrls: [],
      },
    ]);

    const allSources = result.stories.flatMap((story) => story.sources);
    const creatorACount = allSources.filter((source) => source.label === "Creator A (YouTube)").length;
    expect(creatorACount).toBeLessThanOrEqual(2);
    expect(result.stories[0]?.sources[0]?.url).toBe("https://youtube.com/watch?v=pin");
  });

  it("allows creator overage only when no alternative creator exists", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video 1", url: "https://youtube.com/watch?v=1" }),
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video 2", url: "https://youtube.com/watch?v=2" }),
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video 3", url: "https://youtube.com/watch?v=3" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    expect(result.stories[0]?.sources).toHaveLength(3);
    expect(result.allowedOverage.creators).toContain("Creator A (YouTube)");
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it("keeps a YouTube-only story intact when another story has written alternatives", () => {
    const youtubeOnly: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video A", url: "https://youtube.com/watch?v=a" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Video B", url: "https://youtube.com/watch?v=b" }),
      makeItem({ source: "youtube", sourceLabel: "Creator C (YouTube)", title: "Video C", url: "https://youtube.com/watch?v=c" }),
    ];
    const written: NewsletterItem[] = [
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items: youtubeOnly, llmRanked: undefined, pinnedUrls: [] },
      { clusterId: "story-2", items: written, llmRanked: undefined, pinnedUrls: [] },
    ]);

    expect(result.stories[0]?.sources).toHaveLength(3);
    expect(result.stories[1]?.sources).toHaveLength(1);
    expect(result.allowedOverage.youtube).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it("does not break per-story platform diversity with a duplicate-platform swap", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video", url: "https://youtube.com/watch?v=a" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
      makeItem({ source: "pokebeach", sourceLabel: "PokéBeach", title: "PokeBeach", url: "https://pokebeach.com/x" }),
      makeItem({ source: "pokegym", sourceLabel: "PokeGym", title: "PokeGym", url: "https://pokegym.net/x" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "Guide 1", url: "https://tcgplayer.com/1" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "Guide 2", url: "https://tcgplayer.com/2" }),
    ];

    const result = selectSourcesForEdition([
      {
        clusterId: "story-1",
        items,
        llmRanked: items.slice(0, 5).map((item) => ({ reason: "LLM pick", url: item.url })),
        pinnedUrls: [],
      },
    ]);

    const sources = result.stories[0]?.sources ?? [];
    expect(sources).toHaveLength(5);
    expect(sources.some((source) => source.label === "PokeGym")).toBe(true);
    expect(sources.some((source) => source.title === "Guide 2")).toBe(false);
    expect(new Set(sources.map((source) => source.label)).size).toBe(5);
  });

  it("treats a non-YouTube source with a YouTube URL consistently", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "rss", sourceLabel: "RSS", title: "Video via RSS", url: "https://youtube.com/watch?v=rss" }),
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video", url: "https://youtube.com/watch?v=a" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    const sources = result.stories[0]?.sources ?? [];
    expect(sources.map((source) => source.url)).toEqual(["https://reddit.com/r/pkmntcg/x"]);
  });

  it("keeps all five links in a YouTube-only story after a creator replacement", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "A1", url: "https://youtube.com/watch?v=a1" }),
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "A2", url: "https://youtube.com/watch?v=a2" }),
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "A3", url: "https://youtube.com/watch?v=a3" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "B1", url: "https://youtube.com/watch?v=b1" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "B2", url: "https://youtube.com/watch?v=b2" }),
      makeItem({ source: "youtube", sourceLabel: "Creator C (YouTube)", title: "C1", url: "https://youtube.com/watch?v=c1" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    const sources = result.stories[0]?.sources ?? [];
    expect(sources).toHaveLength(5);
    expect(sources.some((source) => source.title === "C1")).toBe(true);
    expect(result.allowedOverage.youtube).toBe(true);
  });

  it("reruns creator enforcement after YouTube cleanup frees a replacement", () => {
    const pinnedItems: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Pinned A (YouTube)", title: "P1", url: "https://youtube.com/watch?v=p1" }),
      makeItem({ source: "youtube", sourceLabel: "Pinned B (YouTube)", title: "P2", url: "https://youtube.com/watch?v=p2" }),
      makeItem({ source: "youtube", sourceLabel: "Pinned C (YouTube)", title: "P3", url: "https://youtube.com/watch?v=p3" }),
      makeItem({ source: "youtube", sourceLabel: "Pinned D (YouTube)", title: "P4", url: "https://youtube.com/watch?v=p4" }),
    ];
    const mixedItems: NewsletterItem[] = [
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "TCG1", url: "https://tcgplayer.com/1" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "TCG2", url: "https://tcgplayer.com/2" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "TCG3", url: "https://tcgplayer.com/3" }),
      makeItem({ source: "pokebeach", sourceLabel: "PokéBeach", title: "PB1", url: "https://pokebeach.com/b1" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "R1", url: "https://reddit.com/r1" }),
      makeItem({ source: "pokebeach", sourceLabel: "PokéBeach", title: "PB2", url: "https://pokebeach.com/b2" }),
    ];
    const youtubeStoryItems: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "PokéBeach", title: "PB Video", url: "https://youtube.com/watch?v=pb" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "R2", url: "https://reddit.com/r2" }),
    ];

    const result = selectSourcesForEdition([
      {
        clusterId: "story-0",
        items: pinnedItems,
        llmRanked: undefined,
        pinnedUrls: pinnedItems.map((item) => item.url),
      },
      { clusterId: "story-1", items: mixedItems, llmRanked: undefined, pinnedUrls: [] },
      { clusterId: "story-2", items: youtubeStoryItems, llmRanked: undefined, pinnedUrls: [] },
    ]);

    const mixedSources = result.stories[1]?.sources ?? [];
    expect(mixedSources.filter((source) => source.label === "TCGPlayer")).toHaveLength(2);
    expect(mixedSources.filter((source) => source.label === "PokéBeach")).toHaveLength(2);
    expect(result.allowedOverage.creators).not.toContain("TCGPlayer");
    expect(result.warnings.some((warning) => warning.includes("TCGPlayer"))).toBe(false);
  });

  it("prefers a new-platform YouTube candidate for a creator fix", () => {
    const creatorStoryItems: NewsletterItem[] = [
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "TCG0-1", url: "https://tcgplayer.com/0-1" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "TCG0-2", url: "https://tcgplayer.com/0-2" }),
      makeItem({ source: "pokegym", sourceLabel: "PokeGym", title: "Gym0", url: "https://pokegym.net/0" }),
    ];
    const mixedStoryItems: NewsletterItem[] = [
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "TCG1", url: "https://tcgplayer.com/1" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "R1", url: "https://reddit.com/r1" }),
      makeItem({ source: "pokebeach", sourceLabel: "PokéBeach", title: "PB1", url: "https://pokebeach.com/1" }),
      makeItem({ source: "limitless", sourceLabel: "Limitless TCG", title: "L1", url: "https://limitlesstcg.com/1" }),
      makeItem({ source: "pokegym", sourceLabel: "PokeGym", title: "Gym1", url: "https://pokegym.net/1" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "R2", url: "https://reddit.com/r2" }),
      makeItem({ source: "youtube", sourceLabel: "Creator Y (YouTube)", title: "Video Y", url: "https://youtube.com/watch?v=y" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-0", items: creatorStoryItems, llmRanked: undefined, pinnedUrls: [] },
      { clusterId: "story-1", items: mixedStoryItems, llmRanked: undefined, pinnedUrls: [] },
    ]);

    const mixedSources = result.stories[1]?.sources ?? [];
    expect(mixedSources.some((source) => source.title === "Video Y")).toBe(true);
    expect(mixedSources.filter((source) => source.label === "r/pkmntcg")).toHaveLength(1);
  });

  it("uses creatorName for unlabeled YouTube creator identity", () => {
    const items: NewsletterItem[] = [
      makeItem({ creatorName: "Channel A", source: "youtube", title: "A1", url: "https://youtube.com/watch?v=a1" }),
      makeItem({ creatorName: "Channel A", source: "youtube", title: "A2", url: "https://youtube.com/watch?v=a2" }),
      makeItem({ creatorName: "Channel A", source: "youtube", title: "A3", url: "https://youtube.com/watch?v=a3" }),
      makeItem({ creatorName: "Channel B", source: "youtube", title: "B1", url: "https://youtube.com/watch?v=b1" }),
      makeItem({ creatorName: "Channel C", source: "youtube", title: "C1", url: "https://youtube.com/watch?v=c1" }),
      makeItem({ creatorName: "Channel D", source: "youtube", title: "D1", url: "https://youtube.com/watch?v=d1" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    const labels = (result.stories[0]?.sources ?? []).map((source) => source.label);
    expect(labels).toHaveLength(5);
    expect(labels.filter((label) => label === "Channel A (YouTube)")).toHaveLength(2);
    expect(labels).toContain("Channel D (YouTube)");
    expect(result.allowedOverage.creators).not.toContain("YouTube");
    expect(result.allowedOverage.creators).not.toContain("Channel A (YouTube)");
  });

  it("does not treat non-YouTube hostnames containing youtube.com as YouTube", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "rss", sourceLabel: "RSS", title: "Not YouTube", url: "https://notyoutube.com/article" }),
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video A", url: "https://youtube.com/watch?v=a" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    const sources = result.stories[0]?.sources ?? [];
    expect(sources).toHaveLength(3);
    expect(result.allowedOverage.youtube).toBe(false);
    expect(result.warnings).toHaveLength(0);
  });

  it("allows exactly 40% YouTube links", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video A", url: "https://youtube.com/watch?v=a" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Video B", url: "https://youtube.com/watch?v=b" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "Guide", url: "https://tcgplayer.com/guide" }),
      makeItem({ source: "pokebeach", sourceLabel: "PokéBeach", title: "Article", url: "https://pokebeach.com/article" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    expect(result.stories[0]?.sources).toHaveLength(5);
    expect(result.allowedOverage.youtube).toBe(false);
    expect(result.warnings).toHaveLength(0);
  });

  it("uses creatorName when a generic sourceLabel is present", () => {
    const items: NewsletterItem[] = [
      makeItem({ creatorName: "@a", source: "twitter", sourceLabel: "Twitter", title: "A1", url: "https://x.com/a/1" }),
      makeItem({ creatorName: "@a", source: "twitter", sourceLabel: "Twitter", title: "A2", url: "https://x.com/a/2" }),
      makeItem({ creatorName: "@a", source: "twitter", sourceLabel: "Twitter", title: "A3", url: "https://x.com/a/3" }),
      makeItem({ creatorName: "@b", source: "twitter", sourceLabel: "Twitter", title: "B1", url: "https://x.com/b/1" }),
      makeItem({ creatorName: "@c", source: "twitter", sourceLabel: "Twitter", title: "C1", url: "https://x.com/c/1" }),
      makeItem({ creatorName: "@d", source: "twitter", sourceLabel: "Twitter", title: "D1", url: "https://x.com/d/1" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    const labels = (result.stories[0]?.sources ?? []).map((source) => source.label);
    expect(labels.filter((label) => label === "@a (Twitter)")).toHaveLength(2);
    expect(labels).toContain("@d (Twitter)");
    expect(result.allowedOverage.creators).not.toContain("Twitter");
    expect(result.allowedOverage.creators).not.toContain("@a (Twitter)");
  });

  it("does not collapse lowercase generic creator labels into one creator", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "youtube", title: "Video 1", url: "https://youtube.com/watch?v=1" }),
      makeItem({ source: "youtube", sourceLabel: "youtube", title: "Video 2", url: "https://youtube.com/watch?v=2" }),
      makeItem({ source: "youtube", sourceLabel: "youtube", title: "Video 3", url: "https://youtube.com/watch?v=3" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    expect(result.stories[0]?.sources).toHaveLength(3);
    expect(result.allowedOverage.creators).not.toContain("youtube");
  });

  it("does not treat a mid-label (YouTube) substring as YouTube", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "pokebeach", sourceLabel: "Interview (YouTube) Drama", title: "Article", url: "https://pokebeach.com/a" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    expect(result.stories[0]?.sources).toHaveLength(2);
    expect(result.allowedOverage.youtube).toBe(false);
    expect(result.warnings).toHaveLength(0);
  });

  it("detects trailing-dot YouTube hostnames", () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "rss", sourceLabel: "RSS", title: "FQDN video", url: "https://www.youtube.com./watch?v=fqdn" }),
      makeItem({ source: "rss", sourceLabel: "RSS", title: "FQDN short", url: "https://youtu.be./short" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
    ];

    const result = selectSourcesForEdition([
      { clusterId: "story-1", items, llmRanked: undefined, pinnedUrls: [] },
    ]);

    expect(result.stories[0]?.sources.map((source) => source.url)).toEqual([
      "https://reddit.com/r/pkmntcg/x",
    ]);
  });
});

// ---------------------------------------------------------------------------
// validateEditionSourceMix
// ---------------------------------------------------------------------------

function makeEditionWithSources(
  sources: readonly { label: string; url: string }[],
): NewsletterEdition {
  return {
    generatedAt: "2026-12-21T00:00:00.000Z",
    id: "2026-12-21",
    intro: "Test edition",
    sections: [
      {
        category: "news",
        emoji: "📰",
        stories: [
          {
            blurb: "Test blurb",
            headline: "Test headline",
            sources: sources.map((source) => ({
              label: source.label,
              title: source.label,
              url: source.url,
            })),
          },
        ],
      },
    ],
  };
}

describe("validateEditionSourceMix", () => {
  it("reports a YouTube cap violation when overage is not allowed", () => {
    const edition = makeEditionWithSources([
      { label: "Creator A (YouTube)", url: "https://youtube.com/watch?v=a" },
      { label: "Creator B (YouTube)", url: "https://youtube.com/watch?v=b" },
      { label: "r/pkmntcg", url: "https://reddit.com/r/pkmntcg/x" },
    ]);

    const violations = validateEditionSourceMix(edition);
    expect(violations.some((violation) => violation.kind === "youtube-cap")).toBe(true);
    expect(
      validateEditionSourceMix(edition, { allowYouTubeOverage: true }),
    ).toHaveLength(0);
  });

  it("reports a YouTube cap violation when a non-YouTube source links to YouTube", () => {
    const edition = makeEditionWithSources([
      { label: "RSS", url: "https://youtube.com/watch?v=rss" },
      { label: "r/pkmntcg", url: "https://reddit.com/r/pkmntcg/x" },
    ]);

    const violations = validateEditionSourceMix(edition);
    expect(violations.some((violation) => violation.kind === "youtube-cap")).toBe(true);
  });

  it("reports a creator limit violation when overage is not allowed", () => {
    const edition = makeEditionWithSources([
      { label: "TCGPlayer", url: "https://tcgplayer.com/1" },
      { label: "TCGPlayer", url: "https://tcgplayer.com/2" },
      { label: "TCGPlayer", url: "https://tcgplayer.com/3" },
    ]);

    const violations = validateEditionSourceMix(edition);
    expect(violations.some((violation) => violation.kind === "creator-limit")).toBe(true);
    expect(
      validateEditionSourceMix(edition, { allowCreatorOverage: ["TCGPlayer"] }),
    ).toHaveLength(0);
  });

  it("builds a SourceMixError when violations remain", () => {
    const edition = makeEditionWithSources([
      { label: "Creator A (YouTube)", url: "https://youtube.com/watch?v=a" },
      { label: "Creator B (YouTube)", url: "https://youtube.com/watch?v=b" },
      { label: "r/pkmntcg", url: "https://reddit.com/r/pkmntcg/x" },
    ]);

    const error = sourceMixErrorForEdition(edition);
    expect(error?._tag).toBe("SourceMixError");
    expect(error?.youtubeLinks).toBe(2);
    expect(error?.totalLinks).toBe(3);
    expect(error?.violations).toHaveLength(1);
    expect(
      sourceMixErrorForEdition(edition, { allowYouTubeOverage: true }),
    ).toBeUndefined();
  });

  it("does not report a violation for a non-YouTube hostname containing youtube.com", () => {
    const edition = makeEditionWithSources([
      { label: "RSS", url: "https://notyoutube.com/article" },
      { label: "r/pkmntcg", url: "https://reddit.com/r/pkmntcg/x" },
    ]);

    expect(validateEditionSourceMix(edition)).toHaveLength(0);
  });

  it("allows exactly 40% YouTube links", () => {
    const edition = makeEditionWithSources([
      { label: "Creator A (YouTube)", url: "https://youtube.com/watch?v=a" },
      { label: "Creator B (YouTube)", url: "https://youtube.com/watch?v=b" },
      { label: "r/pkmntcg", url: "https://reddit.com/r/pkmntcg/x" },
      { label: "TCGPlayer", url: "https://tcgplayer.com/guide" },
      { label: "PokéBeach", url: "https://pokebeach.com/article" },
    ]);

    expect(validateEditionSourceMix(edition)).toHaveLength(0);
  });

  it("does not report a violation for a mid-label (YouTube) substring", () => {
    const edition = makeEditionWithSources([
      { label: "Interview (YouTube) Drama", url: "https://pokebeach.com/a" },
      { label: "r/pkmntcg", url: "https://reddit.com/r/pkmntcg/x" },
    ]);

    expect(validateEditionSourceMix(edition)).toHaveLength(0);
  });

  it("reports a YouTube cap violation for trailing-dot YouTube hostnames", () => {
    const edition = makeEditionWithSources([
      { label: "RSS", url: "https://www.youtube.com./watch?v=fqdn" },
      { label: "RSS", url: "https://youtu.be./short" },
      { label: "r/pkmntcg", url: "https://reddit.com/r/pkmntcg/x" },
    ]);

    const violations = validateEditionSourceMix(edition);
    expect(violations.some((violation) => violation.kind === "youtube-cap")).toBe(true);
  });

  it("fails through validateEditionOrFail with SourceMixError", async () => {
    const edition = makeEditionWithSources([
      { label: "Creator A (YouTube)", url: "https://youtube.com/watch?v=a" },
      { label: "Creator B (YouTube)", url: "https://youtube.com/watch?v=b" },
      { label: "r/pkmntcg", url: "https://reddit.com/r/pkmntcg/x" },
    ]);

    const result = await Effect.runPromise(Effect.either(validateEditionOrFail(edition)));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("SourceMixError");
      expect(result.left.totalLinks).toBe(3);
      expect(result.left.youtubeLinks).toBe(2);
    }
  });
});

// ---------------------------------------------------------------------------
// writeEdition source mix integration
// ---------------------------------------------------------------------------

describe("writeEdition source mix", () => {
  it("corrects a YouTube-heavy fixture selection and includes a written source", async () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video A", url: "https://youtube.com/watch?v=a" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Video B", url: "https://youtube.com/watch?v=b" }),
      makeItem({ source: "youtube", sourceLabel: "Creator C (YouTube)", title: "Video C", url: "https://youtube.com/watch?v=c" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "Guide", url: "https://tcgplayer.com/content/guide" }),
    ];
    const clusters: StoryCluster[] = [
      {
        category: "news",
        id: "story-1",
        itemIndices: [0, 1, 2, 3, 4],
        signals: { recencyHours: 1, sourceCount: 5 },
        topic: "Story 1",
      },
    ];
    const ranked: RankedStory[] = [
      { clusterId: "story-1", rank: 1, reason: "Top story" },
    ];
    const llmResponse = {
      intro: "Intro",
      sections: [
        {
          category: "news",
          emoji: "📰",
          stories: [
            {
              blurb: "Blurb",
              clusterId: "story-1",
              headline: "Headline",
            },
          ],
        },
      ],
    };
    const sourceSelectResponse = {
      picks: [
        {
          clusterId: "story-1",
          sources: items.slice(0, 3).map((item) => ({ reason: "LLM pick", url: item.url })),
        },
      ],
    };
    const layer = makeTestGeminiService([llmResponse, sourceSelectResponse]);

    const result = await Effect.runPromise(
      writeEdition(ranked, clusters, items).pipe(Effect.provide(layer)),
    );

    const sources = result.sections[0]?.stories[0]?.sources ?? [];
    expect(sources.length).toBeGreaterThan(0);
    const youtubeCount = sources.filter((source) => source.url.includes("youtube.com")).length;
    expect(youtubeCount * 5).toBeLessThanOrEqual(sources.length * 2);
    expect(sources.some((source) => source.label === "TCGPlayer")).toBe(true);
  });

  it("passes through a YouTube-only fixture with a warning", async () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Video A", url: "https://youtube.com/watch?v=a" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Video B", url: "https://youtube.com/watch?v=b" }),
      makeItem({ source: "youtube", sourceLabel: "Creator C (YouTube)", title: "Video C", url: "https://youtube.com/watch?v=c" }),
    ];
    const clusters: StoryCluster[] = [
      {
        category: "news",
        id: "story-1",
        itemIndices: [0, 1, 2],
        signals: { recencyHours: 1, sourceCount: 3 },
        topic: "Story 1",
      },
    ];
    const ranked: RankedStory[] = [
      { clusterId: "story-1", rank: 1, reason: "Top story" },
    ];
    const llmResponse = {
      intro: "Intro",
      sections: [
        {
          category: "news",
          emoji: "📰",
          stories: [
            {
              blurb: "Blurb",
              clusterId: "story-1",
              headline: "Headline",
            },
          ],
        },
      ],
    };
    const sourceSelectResponse = {
      picks: [
        {
          clusterId: "story-1",
          sources: items.map((item) => ({ reason: "LLM pick", url: item.url })),
        },
      ],
    };
    const layer = makeTestGeminiService([llmResponse, sourceSelectResponse]);

    const result = await Effect.runPromise(
      writeEdition(ranked, clusters, items).pipe(Effect.provide(layer)),
    );

    expect(result.sections[0]?.stories[0]?.sources).toHaveLength(3);
  });

  it("keeps the story image's source as an anchor when the writer omitted highlights", async () => {
    const items: NewsletterItem[] = [
      makeItem({
        imageUrl: "https://i.ytimg.com/vi/anchor/mqdefault.jpg",
        source: "youtube",
        sourceLabel: "Creator A (YouTube)",
        title: "Top 5 Moments of 2026",
        url: "https://youtube.com/watch?v=anchor",
      }),
      makeItem({
        imageUrl: "https://i.ytimg.com/vi/other/mqdefault.jpg",
        source: "youtube",
        sourceLabel: "Creator B (YouTube)",
        title: "Another Recap",
        url: "https://youtube.com/watch?v=other",
      }),
      makeItem({
        source: "pokemoncard",
        sourceLabel: "PokémonCard.io",
        title: "Weekly Japanese Tournament Result",
        url: "https://pokemoncard.io/article/weekly-result",
      }),
      makeItem({
        source: "reddit",
        sourceLabel: "r/pkmntcg",
        title: "Local Challenge Report",
        url: "https://reddit.com/r/pkmntcg/local-report",
      }),
    ];
    const clusters: StoryCluster[] = [
      {
        category: "tournament-results",
        id: "recap",
        itemIndices: [0, 1, 2, 3],
        signals: { recencyHours: 1, sourceCount: 4 },
        topic: "2026 Competitive Plays",
      },
    ];
    const ranked: RankedStory[] = [
      { clusterId: "recap", rank: 1, reason: "Top story" },
    ];
    const llmResponse = {
      intro: "Intro",
      sections: [
        {
          category: "tournament-results",
          emoji: "🏆",
          stories: [
            {
              blurb: "Relive the best plays of 2026.",
              clusterId: "recap",
              headline: "Relive the Most Hype Competitive Plays of 2026",
              imageUrl: items[0]?.imageUrl,
            },
          ],
        },
      ],
    };
    const sourceSelectResponse = {
      picks: [
        {
          clusterId: "recap",
          sources: items.slice(1).map((item) => ({ reason: "LLM pick", url: item.url })),
        },
      ],
    };
    const layer = makeTestGeminiService([llmResponse, sourceSelectResponse]);

    const result = await Effect.runPromise(
      writeEdition(ranked, clusters, items).pipe(Effect.provide(layer)),
    );

    const story = result.sections[0]?.stories[0];
    expect(story?.sources[0]?.url).toBe("https://youtube.com/watch?v=anchor");
    expect(story?.highlights?.[0]?.url).toBe("https://youtube.com/watch?v=anchor");
  });

  it("preserves pinned highlights through source mix enforcement", async () => {
    const items: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "Creator A (YouTube)", title: "Pinned", url: "https://youtube.com/watch?v=pinned" }),
      makeItem({ source: "youtube", sourceLabel: "Creator B (YouTube)", title: "Video B", url: "https://youtube.com/watch?v=b" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Thread", url: "https://reddit.com/r/pkmntcg/x" }),
      makeItem({ source: "tcgplayer", sourceLabel: "TCGPlayer", title: "Guide", url: "https://tcgplayer.com/x" }),
    ];
    const clusters: StoryCluster[] = [
      {
        category: "news",
        id: "story-1",
        itemIndices: [0, 1, 2, 3],
        signals: { recencyHours: 1, sourceCount: 4 },
        topic: "Story 1",
      },
    ];
    const ranked: RankedStory[] = [
      { clusterId: "story-1", rank: 1, reason: "Top story" },
    ];
    const llmResponse = {
      intro: "Intro",
      sections: [
        {
          category: "news",
          emoji: "📰",
          stories: [
            {
              blurb: "Blurb",
              clusterId: "story-1",
              headline: "Headline",
              highlights: [
                { reason: "Editor pick", url: "https://youtube.com/watch?v=pinned" },
              ],
            },
          ],
        },
      ],
    };
    const sourceSelectResponse = {
      picks: [
        {
          clusterId: "story-1",
          sources: items.map((item) => ({ reason: "LLM pick", url: item.url })),
        },
      ],
    };
    const layer = makeTestGeminiService([llmResponse, sourceSelectResponse]);

    const result = await Effect.runPromise(
      writeEdition(ranked, clusters, items).pipe(Effect.provide(layer)),
    );

    const story = result.sections[0]?.stories[0];
    expect(story?.sources[0]?.url).toBe("https://youtube.com/watch?v=pinned");
    expect(story?.highlights?.[0]?.url).toBe("https://youtube.com/watch?v=pinned");
  });
});
