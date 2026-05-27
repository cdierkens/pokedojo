import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { ContentTypeLiteral, RawItemRowSchema } from "./schema.js";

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
