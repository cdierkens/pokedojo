import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { RedditPost } from "./scraper.js";

import {
  filterPosts,
  getPostContent,
  inferCategory,
  parseRedditListing,
} from "./scraper.js";

// --- Fixtures ---

function makePost(overrides: Partial<RedditPost> = {}): RedditPost {
  return {
    createdUtc: 1716800000,
    flair: null,
    id: "abc123",
    numComments: 5,
    permalink: "/r/pkmntcg/comments/abc123/test_post/",
    score: 25,
    selftext: "This is a test post body",
    stickied: false,
    title: "Test Post Title",
    upvoteRatio: 0.92,
    ...overrides,
  };
}

const VALID_LISTING_JSON = {
  data: {
    children: [
      {
        data: {
          created_utc: 1716800000,
          id: "post1",
          link_flair_text: "Strategy",
          num_comments: 12,
          permalink: "/r/pkmntcg/comments/post1/my_strategy_guide/",
          score: 42,
          selftext: "Here is my strategy guide for the current meta.",
          stickied: false,
          title: "My Strategy Guide",
          upvote_ratio: 0.95,
        },
      },
      {
        data: {
          created_utc: 1716700000,
          id: "post2",
          link_flair_text: null,
          num_comments: 3,
          permalink: "/r/pkmntcg/comments/post2/low_score_post/",
          score: 2,
          selftext: "",
          stickied: false,
          title: "Low Score Post",
          upvote_ratio: 0.6,
        },
      },
      {
        data: {
          created_utc: 1716600000,
          id: "post3",
          link_flair_text: "Announcement",
          num_comments: 50,
          permalink: "/r/pkmntcg/comments/post3/big_announcement/",
          score: 5,
          selftext: "Big announcement about the game.",
          stickied: false,
          title: "Big Announcement",
          upvote_ratio: 0.88,
        },
      },
      {
        data: {
          created_utc: 1716500000,
          id: "post4",
          link_flair_text: "Mod Post",
          num_comments: 0,
          permalink: "/r/pkmntcg/comments/post4/weekly_thread/",
          score: 100,
          selftext: "Weekly discussion thread",
          stickied: true,
          title: "Weekly Discussion Thread",
          upvote_ratio: 0.99,
        },
      },
    ],
  },
};

// --- parseRedditListing ---

describe("parseRedditListing", () => {
  it("parses valid listing JSON into RedditPost array", () => {
    const result = Effect.runSync(parseRedditListing(VALID_LISTING_JSON));
    expect(result).toHaveLength(4);
    expect(result[0]).toEqual({
      createdUtc: 1716800000,
      flair: "Strategy",
      id: "post1",
      numComments: 12,
      permalink: "/r/pkmntcg/comments/post1/my_strategy_guide/",
      score: 42,
      selftext: "Here is my strategy guide for the current meta.",
      stickied: false,
      title: "My Strategy Guide",
      upvoteRatio: 0.95,
    });
  });

  it("fails on invalid JSON structure", () => {
    const result = Effect.runSyncExit(parseRedditListing({ invalid: true }));
    expect(result._tag).toBe("Failure");
  });
});

// --- filterPosts ---

describe("filterPosts", () => {
  it("removes stickied posts", () => {
    const posts = [makePost({ stickied: true }), makePost({ id: "keep", stickied: false })];
    const result = filterPosts(posts);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("keep");
  });

  it("filters by score threshold", () => {
    const posts = [
      makePost({ id: "high", score: 20 }),
      makePost({ id: "low", score: 3 }),
    ];
    const result = filterPosts(posts, { minScore: 10 });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("high");
  });

  it("includes high-signal flair posts below score threshold", () => {
    const posts = [
      makePost({ flair: "Strategy", id: "flair", score: 2 }),
      makePost({ flair: "Meme", id: "no-flair", score: 2 }),
    ];
    const result = filterPosts(posts, { minScore: 10 });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("flair");
  });

  it("respects maxResults limit", () => {
    const posts = Array.from({ length: 20 }, (_, i) =>
      makePost({ id: `post-${i}`, score: 50 }),
    );
    const result = filterPosts(posts, { maxResults: 5 });
    expect(result).toHaveLength(5);
  });

  it("includes all high-signal flairs", () => {
    const flairs = ["Announcement", "Deck List", "Meta Discussion", "News", "Strategy", "Tournament Report"];
    const posts = flairs.map((flair, i) =>
      makePost({ flair, id: `f-${i}`, score: 1 }),
    );
    const result = filterPosts(posts, { minScore: 100 });
    expect(result).toHaveLength(6);
  });
});

// --- inferCategory ---

describe("inferCategory", () => {
  it("maps 'Tournament Report' flair to tournament-results", () => {
    expect(inferCategory(makePost({ flair: "Tournament Report" }))).toBe("tournament-results");
  });

  it("maps 'Meta Discussion' flair to meta-analysis", () => {
    expect(inferCategory(makePost({ flair: "Meta Discussion" }))).toBe("meta-analysis");
  });

  it("maps 'News' flair to news", () => {
    expect(inferCategory(makePost({ flair: "News" }))).toBe("news");
  });

  it("maps 'Deck List' flair to strategy", () => {
    expect(inferCategory(makePost({ flair: "Deck List" }))).toBe("strategy");
  });

  it("falls back to title-based: 'ban' → rules-update", () => {
    expect(inferCategory(makePost({ flair: null, title: "New ban list announced" }))).toBe("rules-update");
  });

  it("falls back to title-based: 'reveal' → set-reveal", () => {
    expect(inferCategory(makePost({ flair: null, title: "New card reveal from set" }))).toBe("set-reveal");
  });

  it("defaults to community when no signal", () => {
    expect(inferCategory(makePost({ flair: null, title: "Just a regular post" }))).toBe("community");
  });
});

// --- getPostContent ---

describe("getPostContent", () => {
  it("returns selftext when present", () => {
    expect(getPostContent(makePost({ selftext: "Full post body here" }))).toBe("Full post body here");
  });

  it("returns title when selftext is empty", () => {
    expect(getPostContent(makePost({ selftext: "" }))).toBe("Test Post Title");
  });

  it("returns title when selftext is [removed]", () => {
    expect(getPostContent(makePost({ selftext: "[removed]" }))).toBe("Test Post Title");
  });

  it("returns title when selftext is [deleted]", () => {
    expect(getPostContent(makePost({ selftext: "[deleted]" }))).toBe("Test Post Title");
  });

  it("trims whitespace from selftext", () => {
    expect(getPostContent(makePost({ selftext: "  content  " }))).toBe("content");
  });
});
