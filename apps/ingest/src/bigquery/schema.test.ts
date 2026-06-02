import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "./schema.js";

import { ContentTypeLiteral, RawItemRowSchema, toNewsletterItem } from "./schema.js";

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
