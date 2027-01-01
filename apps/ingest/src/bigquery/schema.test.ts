import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import type { EnrichedNewsletterItem } from "../adapters/newsletter-item.js";
import type { RawItemRow } from "./schema.js";

import { ContentTypeLiteral, RawItemRowSchema, toNewsletterItem, toRawItemRow } from "./schema.js";

describe("RawItemRowSchema", () => {
  it("requires content_type field", () => {
    const row = {
      category: "core",
      content_hash: "abc123",
      content_type: "card",
      ingested_at: "2025-01-01T00:00:00Z",
      metadata: null,
      published_at: "2025-01-01T00:00:00Z",
      row_id: "tcgdex:test:run1",
      run_id: "run1",
      source: "tcgdex",
      source_item_id: "test-card",
      tags: [],
      title: "Test Card",
    };
    const result = Schema.decodeUnknownSync(RawItemRowSchema)(row);
    expect(result.content_type).toBe("card");
  });

  it("rejects invalid content_type", () => {
    const row = {
      category: "core",
      content_hash: "abc123",
      content_type: "invalid_type",
      ingested_at: "2025-01-01T00:00:00Z",
      metadata: null,
      published_at: "2025-01-01T00:00:00Z",
      row_id: "tcgdex:test:run1",
      run_id: "run1",
      source: "tcgdex",
      source_item_id: "test-card",
      tags: [],
      title: "Test Card",
    };
    expect(() => Schema.decodeUnknownSync(RawItemRowSchema)(row)).toThrow();
  });

  it("rejects row without content_type", () => {
    const row = {
      category: "core",
      content_hash: "abc123",
      ingested_at: "2025-01-01T00:00:00Z",
      metadata: null,
      published_at: "2025-01-01T00:00:00Z",
      row_id: "tcgdex:test:run1",
      run_id: "run1",
      source: "tcgdex",
      source_item_id: "test-card",
      tags: [],
      title: "Test Card",
    };
    expect(() => Schema.decodeUnknownSync(RawItemRowSchema)(row)).toThrow();
  });
});

describe("ContentTypeLiteral", () => {
  it("accepts all valid content types", () => {
    const types = ["card", "deck_list", "tournament_result", "transcript", "article"];
    for (const t of types) {
      expect(Schema.decodeUnknownSync(ContentTypeLiteral)(t)).toBe(t);
    }
  });

  it("rejects unknown content types", () => {
    expect(() => Schema.decodeUnknownSync(ContentTypeLiteral)("video")).toThrow();
  });
});

describe("toNewsletterItem — published date fallback", () => {
  it("falls back to ingested_at when published_at is null", () => {
    const row: RawItemRow = {
      category: "news",
      content_hash: "abc123",
      content_type: "article",
      ingested_at: "2026-12-21T09:03:24.000Z",
      metadata: null,
      published_at: null,
      row_id: "pokebeach:article:test",
      run_id: "run-1",
      source: "pokebeach",
      source_item_id: "test",
      tags: [],
      title: "Test Article",
    };

    expect(toNewsletterItem(row).publishedAt).toBe("2026-12-21");
  });
});

// --- toNewsletterItem URL resolution ---

function makeRow(overrides: Partial<RawItemRow>): RawItemRow {
  return {
    category: "community",
    content_hash: "abc123",
    content_type: "post",
    ingested_at: "2026-05-25T00:00:00Z",
    metadata: null,
    published_at: "2026-05-25T00:00:00Z",
    row_id: "test:1:run1",
    run_id: "run1",
    source: "reddit",
    source_item_id: "abc123",
    tags: [],
    title: "Test Post",
    ...overrides,
  };
}

describe("toNewsletterItem — URL resolution", () => {
  it("uses canonicalUrl from metadata when available", () => {
    const row = makeRow({
      metadata: { canonicalUrl: "https://reddit.com/r/pkmntcg/comments/abc123/my_post/" },
    });
    expect(toNewsletterItem(row).url).toBe("https://reddit.com/r/pkmntcg/comments/abc123/my_post/");
  });

  it("uses source_url from metadata when canonicalUrl is missing", () => {
    const row = makeRow({
      metadata: { source_url: "https://reddit.com/r/pkmntcg/comments/abc123" },
    });
    expect(toNewsletterItem(row).url).toBe("https://reddit.com/r/pkmntcg/comments/abc123");
  });

  it("falls back to constructed Reddit URL when metadata has no URL fields", () => {
    const row = makeRow({
      metadata: { selftext: "some discussion text" },
      source: "reddit",
      source_item_id: "xyz789",
    });
    expect(toNewsletterItem(row).url).toBe("https://reddit.com/r/pkmntcg/comments/xyz789");
  });

  it("falls back to constructed Reddit URL when metadata is null", () => {
    const row = makeRow({
      metadata: null,
      source: "reddit",
      source_item_id: "post42",
    });
    expect(toNewsletterItem(row).url).toBe("https://reddit.com/r/pkmntcg/comments/post42");
  });

  it("constructs YouTube URL from source_item_id", () => {
    const row = makeRow({
      metadata: null,
      source: "youtube",
      source_item_id: "dQw4w9WgXcQ",
    });
    expect(toNewsletterItem(row).url).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });

  it("returns empty string for unknown sources without metadata URL", () => {
    const row = makeRow({
      metadata: null,
      source: "limitless",
      source_item_id: "tourney1",
    });
    expect(toNewsletterItem(row).url).toBe("");
  });
});

describe("toNewsletterItem — JSON metadata", () => {
  it("parses JSON-string metadata fields", () => {
    const row = makeRow({
      metadata: JSON.stringify({
        canonicalUrl: "https://example.com/canonical",
        channel_name: "Test Channel",
        summary: "String metadata summary",
      }),
    });

    const item = toNewsletterItem(row);
    expect(item.url).toBe("https://example.com/canonical");
    expect(item.creatorName).toBe("Test Channel");
    expect(item.summary).toBe("String metadata summary");
  });

  it.each(["{bad", "[1,2]"])("falls back for malformed or non-record metadata string %s", (metadata) => {
    const row = makeRow({ metadata, title: "Fallback Title" });

    const item = toNewsletterItem(row);
    expect(item.summary).toBe("Fallback Title");
    expect(item.creatorName).toBeUndefined();
    expect(item.url).toBe("https://reddit.com/r/pkmntcg/comments/abc123");
  });
});

describe("toRawItemRow → toNewsletterItem round trip", () => {
  it("preserves YouTube creator metadata", () => {
    const item: EnrichedNewsletterItem = {
      category: "community",
      creatorName: "AzulGG",
      publishedAt: "2026-12-21",
      source: "youtube",
      sourceItemId: "abc123",
      sourceLabel: "AzulGG (YouTube)",
      summary: "Summary",
      title: "Title",
      url: "https://youtube.com/watch?v=abc123",
    };

    const decoded = toNewsletterItem(toRawItemRow(item, "run-1"));

    expect(decoded.creatorName).toBe("AzulGG");
    expect(decoded.sourceLabel).toBe("AzulGG (YouTube)");
  });
});

describe("toNewsletterItem — creatorName extraction", () => {
  it("extracts channel_name for YouTube rows", () => {
    const row = makeRow({
      metadata: { channel_name: "TrickyGym" },
      source: "youtube",
      source_item_id: "vid1",
    });
    expect(toNewsletterItem(row).creatorName).toBe("TrickyGym");
  });

  it("extracts @author_handle for Twitter rows", () => {
    const row = makeRow({
      metadata: { author_handle: "pokeprofessor", author_name: "Poké Professor" },
      source: "twitter",
      source_item_id: "tweet1",
    });
    expect(toNewsletterItem(row).creatorName).toBe("@pokeprofessor");
  });

  it("falls back to author_name when author_handle missing", () => {
    const row = makeRow({
      metadata: { author_name: "Some Author" },
      source: "pokebeach",
      source_item_id: "art1",
    });
    expect(toNewsletterItem(row).creatorName).toBe("Some Author");
  });

  it("returns undefined when no creator metadata", () => {
    const row = makeRow({ metadata: null });
    expect(toNewsletterItem(row).creatorName).toBeUndefined();
  });
});

describe("toNewsletterItem — source attribution", () => {
  it("maps pokemoncard source correctly (not reddit)", () => {
    const row = makeRow({
      metadata: { canonicalUrl: "https://pokemoncard.io/article/meta-report" },
      source: "pokemoncard",
      source_item_id: "art1",
    });
    const item = toNewsletterItem(row);
    expect(item.source).toBe("pokemoncard");
    expect(item.sourceLabel).toBe("PokémonCard.io");
  });

  it("maps tcgplayer source correctly (not reddit)", () => {
    const row = makeRow({
      metadata: { canonicalUrl: "https://infinite.tcgplayer.com/article/test" },
      source: "tcgplayer",
      source_item_id: "art1",
    });
    const item = toNewsletterItem(row);
    expect(item.source).toBe("tcgplayer");
    expect(item.sourceLabel).toBe("TCGPlayer");
  });

  it("prefers sourceDisplayName from metadata over legacy fallback", () => {
    const row = makeRow({
      metadata: { sourceDisplayName: "My Custom Label" },
      source: "limitless",
      source_item_id: "t1",
    });
    expect(toNewsletterItem(row).sourceLabel).toBe("My Custom Label");
  });

  it("includes channel name with sourceDisplayName for YouTube", () => {
    const row = makeRow({
      metadata: { channel_name: "OmniPoke", sourceDisplayName: "YouTube" },
      source: "youtube",
      source_item_id: "v1",
    });
    expect(toNewsletterItem(row).sourceLabel).toBe("OmniPoke (YouTube)");
  });
});
