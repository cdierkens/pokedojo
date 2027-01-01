import { describe, expect, it } from "vitest";

import { extractTextFromItem } from "../extract-text.js";

describe("extractTextFromItem", () => {
  it("extracts transcript_text from vod_transcript items", () => {
    const result = extractTextFromItem({
      content_type: "vod_transcript",
      metadata: { transcript_text: "Turn 1: Player uses Boss's Orders..." },
      title: "Pro Match VOD",
    });
    expect(result).toBe("Pro Match VOD\n\nTurn 1: Player uses Boss's Orders...");
  });

  it("extracts body_text from article items", () => {
    const result = extractTextFromItem({
      content_type: "article",
      metadata: { body_text: "In this meta, gusting is king..." },
      title: "Meta Analysis",
    });
    expect(result).toBe("Meta Analysis\n\nIn this meta, gusting is king...");
  });

  it("extracts selftext from post items", () => {
    const result = extractTextFromItem({
      content_type: "post",
      metadata: { selftext: "How do I counter bench sniping?" },
      title: "Help with matchup",
    });
    expect(result).toBe("Help with matchup\n\nHow do I counter bench sniping?");
  });

  it("extracts fullText from tweet items", () => {
    const result = extractTextFromItem({
      content_type: "tweet",
      metadata: { fullText: "Just got donked turn 1 again" },
      title: "",
    });
    expect(result).toBe("Just got donked turn 1 again");
  });

  it("returns undefined for unsupported content types", () => {
    const result = extractTextFromItem({
      content_type: "deck_list",
      metadata: { cards: [] },
      title: "My Deck",
    });
    expect(result).toBeUndefined();
  });

  it("returns undefined when metadata field is missing", () => {
    const result = extractTextFromItem({
      content_type: "vod_transcript",
      metadata: {},
      title: "No transcript",
    });
    expect(result).toBeUndefined();
  });

  it("handles string-encoded JSON metadata", () => {
    const result = extractTextFromItem({
      content_type: "post",
      metadata: JSON.stringify({ selftext: "Prize mapping is key" }),
      title: "",
    });
    expect(result).toBe("Prize mapping is key");
  });

  it("returns undefined for missing, non-record, and malformed metadata", () => {
    expect(extractTextFromItem({ content_type: "post", metadata: null, title: "" })).toBeUndefined();
    expect(extractTextFromItem({ content_type: "post", metadata: [], title: "" })).toBeUndefined();
    expect(extractTextFromItem({ content_type: "post", metadata: "{bad", title: "" })).toBeUndefined();
  });

  it("skips title when empty", () => {
    const result = extractTextFromItem({
      content_type: "article",
      metadata: { body_text: "Some article content" },
      title: "  ",
    });
    expect(result).toBe("Some article content");
  });
});
