import { describe, expect, it } from "vitest";

import { buildSitemapXml, type SitemapEntry } from "./sitemap";

describe("buildSitemapXml", () => {
  it("generates valid XML for entries", () => {
    const entries: SitemapEntry[] = [
      { lastmod: "2026-01-01", loc: "https://pokedojo.pro/", priority: 1.0 },
      { loc: "https://pokedojo.pro/articles", priority: 0.8 },
    ];
    const xml = buildSitemapXml(entries);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain("<urlset");
    expect(xml).toContain("<loc>https://pokedojo.pro/</loc>");
    expect(xml).toContain("<lastmod>2026-01-01</lastmod>");
    expect(xml).toContain("<priority>1.0</priority>");
    expect(xml).toContain("<loc>https://pokedojo.pro/articles</loc>");
  });

  it("omits optional fields when not provided", () => {
    const entries: SitemapEntry[] = [
      { loc: "https://pokedojo.pro/glossary" },
    ];
    const xml = buildSitemapXml(entries);
    expect(xml).toContain("<loc>https://pokedojo.pro/glossary</loc>");
    expect(xml).not.toContain("<lastmod>");
    expect(xml).not.toContain("<priority>");
  });

  it("returns valid XML for empty entries", () => {
    const xml = buildSitemapXml([]);
    expect(xml).toContain("<urlset");
    expect(xml).toContain("</urlset>");
  });

  it("escapes special XML characters in URLs", () => {
    const entries: SitemapEntry[] = [
      { loc: "https://pokedojo.pro/search?q=test&page=1" },
    ];
    const xml = buildSitemapXml(entries);
    expect(xml).toContain("&amp;");
    expect(xml).not.toContain("&page");
  });
});
