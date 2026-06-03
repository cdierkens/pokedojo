import { describe, expect, it } from "vitest";

import { buildMeta } from "./meta";

describe("buildMeta", () => {
  it("returns title and description meta tags", () => {
    const result = buildMeta({
      description: "A test description",
      title: "Test Article",
      url: "https://pokedojo.pro/articles/test",
    });
    expect(result).toContainEqual({ title: "Test Article | PokeDojo" });
    expect(result).toContainEqual({ content: "A test description", name: "description" });
  });

  it("returns Open Graph tags", () => {
    const result = buildMeta({
      description: "A test description",
      title: "Test Article",
      url: "https://pokedojo.pro/articles/test",
    });
    expect(result).toContainEqual({ content: "Test Article | PokeDojo", property: "og:title" });
    expect(result).toContainEqual({ content: "A test description", property: "og:description" });
    expect(result).toContainEqual({ content: "https://pokedojo.pro/articles/test", property: "og:url" });
    expect(result).toContainEqual({ content: "article", property: "og:type" });
    expect(result).toContainEqual({ content: "PokeDojo", property: "og:site_name" });
  });

  it("returns Twitter card tags", () => {
    const result = buildMeta({
      description: "A test description",
      title: "Test Article",
      url: "https://pokedojo.pro/articles/test",
    });
    expect(result).toContainEqual({ content: "summary_large_image", name: "twitter:card" });
    expect(result).toContainEqual({ content: "Test Article | PokeDojo", name: "twitter:title" });
    expect(result).toContainEqual({ content: "A test description", name: "twitter:description" });
  });

  it("returns canonical link tag", () => {
    const result = buildMeta({
      description: "Test",
      title: "Test",
      url: "https://pokedojo.pro/articles/test",
    });
    expect(result).toContainEqual({ href: "https://pokedojo.pro/articles/test", rel: "canonical", tagName: "link" });
  });

  it("uses default OG image when none provided", () => {
    const result = buildMeta({
      description: "Test",
      title: "Test",
      url: "https://pokedojo.pro/test",
    });
    expect(result).toContainEqual({ content: "https://pokedojo.pro/images/og-default.png", property: "og:image" });
  });

  it("uses custom image when provided", () => {
    const result = buildMeta({
      description: "Test",
      image: "https://pokedojo.pro/images/custom.png",
      title: "Test",
      url: "https://pokedojo.pro/test",
    });
    expect(result).toContainEqual({ content: "https://pokedojo.pro/images/custom.png", property: "og:image" });
  });

  it("uses 'website' type for homepage", () => {
    const result = buildMeta({
      description: "Master every matchup",
      title: "PokeDojo",
      type: "website",
      url: "https://pokedojo.pro",
    });
    expect(result).toContainEqual({ content: "website", property: "og:type" });
  });

  it("omits title suffix when noSuffix is true", () => {
    const result = buildMeta({
      description: "Test",
      noSuffix: true,
      title: "PokeDojo — Master Every Matchup",
      url: "https://pokedojo.pro",
    });
    expect(result).toContainEqual({ title: "PokeDojo — Master Every Matchup" });
  });
});
