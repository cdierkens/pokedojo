import { describe, expect, it } from "vitest";

import { buildRssFeed, type RssItem } from "./rss";

describe("buildRssFeed", () => {
  it("generates valid RSS 2.0 XML", () => {
    const items: RssItem[] = [
      { description: "A test", link: "https://pokedojo.pro/articles/test", pubDate: "2026-01-15", title: "Test Article" },
    ];
    const xml = buildRssFeed(items);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain("<rss");
    expect(xml).toContain("<channel>");
    expect(xml).toContain("<title>PokeDojo</title>");
    expect(xml).toContain("<item>");
    expect(xml).toContain("<title>Test Article</title>");
    expect(xml).toContain("<link>https://pokedojo.pro/articles/test</link>");
    expect(xml).toContain("<guid>https://pokedojo.pro/articles/test</guid>");
  });

  it("generates valid XML for empty items", () => {
    const xml = buildRssFeed([]);
    expect(xml).toContain("<channel>");
    expect(xml).toContain("</channel>");
    expect(xml).not.toContain("<item>");
  });

  it("escapes special characters in content", () => {
    const items: RssItem[] = [
      { description: "Use <em>bold</em> & italic", link: "https://pokedojo.pro/articles/test", pubDate: "2026-01-15", title: "Tips & Tricks" },
    ];
    const xml = buildRssFeed(items);
    expect(xml).toContain("Tips &amp; Tricks");
    expect(xml).toContain("&amp; italic");
  });
});
