import { describe, expect, it } from "vitest";

import {
  articleJsonLd,
  breadcrumbJsonLd,
  organizationJsonLd,
  webSiteJsonLd,
} from "./structured-data";

describe("webSiteJsonLd", () => {
  it("returns WebSite schema", () => {
    const result = webSiteJsonLd();
    expect(result["@context"]).toBe("https://schema.org");
    expect(result["@type"]).toBe("WebSite");
    expect(result.name).toBe("PokeDojo");
    expect(result.url).toBe("https://pokedojo.pro");
    expect(result.description).toBe(
      "Free Pokémon TCG deck tools, card search, guides, and strategy articles for competitive players.",
    );
  });
});

describe("organizationJsonLd", () => {
  it("returns Organization schema", () => {
    const result = organizationJsonLd();
    expect(result["@type"]).toBe("Organization");
    expect(result.name).toBe("PokeDojo");
    expect(result.url).toBe("https://pokedojo.pro");
  });
});

describe("articleJsonLd", () => {
  it("returns Article schema with all fields", () => {
    const result = articleJsonLd({
      description: "A description",
      publishedAt: "2026-01-15",
      title: "Test Article",
      url: "https://pokedojo.pro/articles/test",
    });
    expect(result["@type"]).toBe("Article");
    expect(result.headline).toBe("Test Article");
    expect(result.description).toBe("A description");
    expect(result.datePublished).toBe("2026-01-15");
    expect(result.mainEntityOfPage).toBe("https://pokedojo.pro/articles/test");
    expect(result.publisher["@type"]).toBe("Organization");
  });

  it("includes updatedAt as dateModified when provided", () => {
    const result = articleJsonLd({
      description: "Test",
      publishedAt: "2026-01-15",
      title: "Test",
      updatedAt: "2026-01-20",
      url: "https://pokedojo.pro/articles/test",
    });
    expect(result.dateModified).toBe("2026-01-20");
  });

  it("omits dateModified when updatedAt not provided", () => {
    const result = articleJsonLd({
      description: "Test",
      publishedAt: "2026-01-15",
      title: "Test",
      url: "https://pokedojo.pro/articles/test",
    });
    expect(result.dateModified).toBeUndefined();
  });
});

describe("breadcrumbJsonLd", () => {
  it("returns BreadcrumbList with correct positions", () => {
    const result = breadcrumbJsonLd([
      { name: "Home", url: "https://pokedojo.pro" },
      { name: "Articles", url: "https://pokedojo.pro/articles" },
      { name: "Test Article" },
    ]);
    expect(result["@type"]).toBe("BreadcrumbList");
    expect(result.itemListElement).toHaveLength(3);
    expect(result.itemListElement[0].position).toBe(1);
    expect(result.itemListElement[0].item).toBe("https://pokedojo.pro");
    expect(result.itemListElement[2].name).toBe("Test Article");
    expect(result.itemListElement[2].item).toBeUndefined();
  });
});
