/**
 * Tests for pipeline schemas — ensures decode/encode works for valid data
 * and rejects invalid data.
 */
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  ClusterResponseSchema,
  GeminiRankedSourceSchema,
  GeminiWriteResponseSchema,
  type NewsletterEdition,
  NewsletterEditionSchema,
  RankResponseSchema,
  SECTION_META,
  StoryClusterSchema,
  WriteResponseSchema,
} from "./types.js";

// ---------------------------------------------------------------------------
// ClusterResponseSchema
// ---------------------------------------------------------------------------

describe("ClusterResponseSchema", () => {
  it("should decode valid cluster response", async () => {
    const raw = {
      clusters: [
        { category: "news", id: "test-cluster", itemIndices: [0, 1], topic: "Test Topic" },
      ],
    };

    const result = await Effect.runPromise(
      Schema.decodeUnknown(ClusterResponseSchema)(raw),
    );

    expect(result.clusters).toHaveLength(1);
    expect(result.clusters[0].id).toBe("test-cluster");
    expect(result.clusters[0].itemIndices).toEqual([0, 1]);
  });

  it("should reject missing clusters field", async () => {
    const raw = { notClusters: [] };

    const result = Effect.runPromise(
      Schema.decodeUnknown(ClusterResponseSchema)(raw),
    );

    await expect(result).rejects.toThrow();
  });

  it("should reject cluster with missing topic", async () => {
    const raw = {
      clusters: [{ category: "news", id: "test", itemIndices: [0] }],
    };

    const result = Effect.runPromise(
      Schema.decodeUnknown(ClusterResponseSchema)(raw),
    );

    await expect(result).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// RankResponseSchema
// ---------------------------------------------------------------------------

describe("RankResponseSchema", () => {
  it("should decode valid rank response", async () => {
    const raw = {
      selected: [
        { clusterId: "cluster-1", rank: 1, reason: "Top story" },
        { clusterId: "cluster-2", rank: 2, reason: "Important meta shift" },
      ],
    };

    const result = await Effect.runPromise(
      Schema.decodeUnknown(RankResponseSchema)(raw),
    );

    expect(result.selected).toHaveLength(2);
    expect(result.selected[0].clusterId).toBe("cluster-1");
    expect(result.selected[0].rank).toBe(1);
  });

  it("should reject missing selected field", async () => {
    const result = Effect.runPromise(
      Schema.decodeUnknown(RankResponseSchema)({}),
    );

    await expect(result).rejects.toThrow();
  });

  it("should reject non-numeric rank", async () => {
    const raw = {
      selected: [{ clusterId: "c1", rank: "first", reason: "test" }],
    };

    const result = Effect.runPromise(
      Schema.decodeUnknown(RankResponseSchema)(raw),
    );

    await expect(result).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// StoryClusterSchema
// ---------------------------------------------------------------------------

describe("StoryClusterSchema", () => {
  it("should decode valid story cluster", async () => {
    const raw = {
      category: "tournament-results",
      id: "naic-results",
      itemIndices: [0, 2, 5],
      signals: { recencyHours: 12, sourceCount: 3 },
      topic: "NAIC 2026 Results",
    };

    const result = await Effect.runPromise(
      Schema.decodeUnknown(StoryClusterSchema)(raw),
    );

    expect(result.category).toBe("tournament-results");
    expect(result.signals.sourceCount).toBe(3);
  });

  it("should reject invalid category", async () => {
    const raw = {
      category: "invalid-category",
      id: "test",
      itemIndices: [0],
      signals: { recencyHours: 1, sourceCount: 1 },
      topic: "Test",
    };

    const result = Effect.runPromise(
      Schema.decodeUnknown(StoryClusterSchema)(raw),
    );

    await expect(result).rejects.toThrow();
  });

  it("should allow optional signal fields", async () => {
    const raw = {
      category: "news",
      id: "test",
      itemIndices: [0],
      signals: { maxRedditScore: 500, maxYouTubeViews: 10000, recencyHours: 1, sourceCount: 2 },
      topic: "Test",
    };

    const result = await Effect.runPromise(
      Schema.decodeUnknown(StoryClusterSchema)(raw),
    );

    expect(result.signals.maxRedditScore).toBe(500);
    expect(result.signals.maxYouTubeViews).toBe(10000);
  });
});

// ---------------------------------------------------------------------------
// NewsletterEditionSchema / WriteResponseSchema
// ---------------------------------------------------------------------------

describe("NewsletterEditionSchema", () => {
  const validEdition: NewsletterEdition = {
    generatedAt: "2026-05-25T12:00:00Z",
    id: "2026-05-25",
    intro: "Big week in competitive Pokémon!",
    sections: [
      {
        category: "tournament-results",
        emoji: "🏆",
        stories: [
          {
            blurb: "Charizard ex swept the competition at NAIC.",
            headline: "Charizard ex Dominates NAIC",
            sources: [
              { label: "PokéBeach", title: "NAIC Results", url: "https://pokebeach.com/naic" },
            ],
          },
        ],
      },
    ],
  };

  it("should decode a valid edition", async () => {
    const result = await Effect.runPromise(
      Schema.decodeUnknown(NewsletterEditionSchema)(validEdition),
    );

    expect(result.id).toBe("2026-05-25");
    expect(result.sections).toHaveLength(1);
    expect(result.sections[0].stories[0].headline).toBe("Charizard ex Dominates NAIC");
  });

  it("WriteResponseSchema is the same as NewsletterEditionSchema", () => {
    expect(WriteResponseSchema).toBe(NewsletterEditionSchema);
  });

  it("should reject edition missing intro", async () => {
    const { intro: _intro, ...noIntro } = validEdition;

    const result = Effect.runPromise(
      Schema.decodeUnknown(NewsletterEditionSchema)(noIntro),
    );

    await expect(result).rejects.toThrow();
  });

  it("should reject story missing sources", async () => {
    const badEdition = {
      ...validEdition,
      sections: [
        {
          category: "news",
          emoji: "📰",
          stories: [{ blurb: "test", headline: "test" }],
        },
      ],
    };

    const result = Effect.runPromise(
      Schema.decodeUnknown(NewsletterEditionSchema)(badEdition),
    );

    await expect(result).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// GeminiRankedSourceSchema
// ---------------------------------------------------------------------------

describe("GeminiRankedSourceSchema", () => {
  it("should decode a valid ranked source", async () => {
    const raw = {
      reason: "Best tournament coverage",
      url: "https://pokebeach.com/naic-results",
    };

    const result = await Effect.runPromise(
      Schema.decodeUnknown(GeminiRankedSourceSchema)(raw),
    );

    expect(result.url).toBe("https://pokebeach.com/naic-results");
    expect(result.reason).toBe("Best tournament coverage");
  });

  it("should reject missing url", async () => {
    const raw = { reason: "Good source" };

    const result = Effect.runPromise(
      Schema.decodeUnknown(GeminiRankedSourceSchema)(raw),
    );

    await expect(result).rejects.toThrow();
  });

  it("should reject missing reason", async () => {
    const raw = { url: "https://example.com" };

    const result = Effect.runPromise(
      Schema.decodeUnknown(GeminiRankedSourceSchema)(raw),
    );

    await expect(result).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// GeminiWriteResponseSchema (with topSources)
// ---------------------------------------------------------------------------

describe("GeminiWriteResponseSchema with highlights", () => {
  it("should decode a write response that includes highlights", async () => {
    const raw = {
      generatedAt: "2026-07-13T12:00:00Z",
      id: "2026-07-13",
      intro: "A big week.",
      sections: [
        {
          category: "strategy",
          emoji: "🎯",
          stories: [
            {
              blurb: "Gardevoir adapts.",
              headline: "Gardevoir Keeps Winning",
              highlights: [
                { reason: "editor anchor", url: "https://youtube.com/watch?v=1" },
              ],
            },
          ],
        },
      ],
    };
    const result = await Effect.runPromise(Schema.decodeUnknown(GeminiWriteResponseSchema)(raw));
    expect(result.sections[0].stories[0].highlights).toHaveLength(1);
    expect(result.sections[0].stories[0].highlights?.[0].url).toBe("https://youtube.com/watch?v=1");
  });
});

describe("GeminiWriteResponseSchema with topSources", () => {
  it("should decode a write response that includes topSources", async () => {
    const raw = {
      generatedAt: "2026-06-02T12:00:00Z",
      id: "2026-06-02",
      intro: "A big week.",
      sections: [
        {
          category: "strategy",
          emoji: "🎯",
          stories: [
            {
              blurb: "Gardevoir adapts.",
              headline: "Gardevoir Keeps Winning",
              topSources: [
                { reason: "Best analysis", url: "https://youtube.com/watch?v=1" },
                { reason: "Data-backed", url: "https://pokebeach.com/gardevoir" },
              ],
            },
          ],
        },
      ],
    };

    const result = await Effect.runPromise(
      Schema.decodeUnknown(GeminiWriteResponseSchema)(raw),
    );

    expect(result.sections[0].stories[0].topSources).toHaveLength(2);
    expect(result.sections[0].stories[0].topSources?.[0].url).toBe(
      "https://youtube.com/watch?v=1",
    );
  });

  it("should decode a write response without topSources (backward compat)", async () => {
    const raw = {
      generatedAt: "2026-06-02T12:00:00Z",
      id: "2026-06-02",
      intro: "A big week.",
      sections: [
        {
          category: "strategy",
          emoji: "🎯",
          stories: [
            {
              blurb: "Gardevoir adapts.",
              headline: "Gardevoir Keeps Winning",
            },
          ],
        },
      ],
    };

    const result = await Effect.runPromise(
      Schema.decodeUnknown(GeminiWriteResponseSchema)(raw),
    );

    expect(result.sections[0].stories[0].topSources).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// SECTION_META
// ---------------------------------------------------------------------------

describe("SECTION_META", () => {
  it("should have entries for all 8 categories", () => {
    const expectedCategories = [
      "community",
      "event-announcement",
      "meta-analysis",
      "news",
      "rules-update",
      "set-reveal",
      "strategy",
      "tournament-results",
    ];

    for (const cat of expectedCategories) {
      expect(SECTION_META[cat]).toBeDefined();
      expect(SECTION_META[cat].emoji).toBeTruthy();
      expect(SECTION_META[cat].heading).toBeTruthy();
    }
  });
});
