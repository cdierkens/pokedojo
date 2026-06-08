import { describe, expect, it } from "vitest";

import { extractArticleBody, parseArticleListing } from "../scraper.js";

describe("tcgplayer/scraper", () => {
  describe("parseArticleListing", () => {
    it("extracts articles from listing HTML", () => {
      const html = `
        <html><body>
          <div class="martech-card">
            <a class="martech-base-link" href="/content/article/Best-Decks-For-June/abc-123-uuid/"></a>
            <h3 data-testid="title">Best Decks for June 2026 Standard Format</h3>
            <span data-testid="author">John Smith</span>
            <time data-testid="date">Jun 5, 2026</time>
          </div>
          <div class="martech-card">
            <a class="martech-base-link" href="/content/article/Price-Spikes-This-Week/def-456-uuid/"></a>
            <h3 data-testid="title">Price Spikes This Week in Pokemon TCG</h3>
            <span data-testid="author">Jane Doe</span>
            <time data-testid="date">Jun 4, 2026</time>
          </div>
          <div class="martech-card">
            <a class="martech-base-link" href="/content/article/Charizard-Deck-Guide/ghi-789-uuid/"></a>
            <h3 data-testid="title">Complete Charizard ex Deck Guide for Beginners</h3>
            <span data-testid="author">Bob Lee</span>
            <time data-testid="date">Jun 3, 2026</time>
          </div>
        </body></html>
      `;

      const result = parseArticleListing(html);

      // Should skip the price article
      expect(result.length).toBe(2);
      expect(result[0].title).toContain("Best Decks");
      expect(result[0].uuid).toBe("abc-123-uuid");
      expect(result[0].url).toBe("https://infinite.tcgplayer.com/article/Best-Decks-For-June/abc-123-uuid/");
      expect(result[0].author).toBe("John Smith");
      expect(result[1].title).toContain("Charizard");
    });

    it("transforms /content/article/ URLs to /article/ URLs", () => {
      const html = `
        <html><body>
          <div class="martech-card">
            <a class="martech-base-link" href="/content/article/My-Deck-Guide/some-uuid-here/"></a>
            <h3 data-testid="title">My Amazing Deck Guide for Worlds 2026</h3>
            <span data-testid="author">Author</span>
            <time data-testid="date">Jan 1, 2026</time>
          </div>
        </body></html>
      `;

      const result = parseArticleListing(html);
      expect(result[0].url).toBe("https://infinite.tcgplayer.com/article/My-Deck-Guide/some-uuid-here/");
    });

    it("deduplicates by UUID", () => {
      const html = `
        <html><body>
          <div class="martech-card">
            <a class="martech-base-link" href="/content/article/Same-Article/uuid-1/"></a>
            <h3 data-testid="title">Same Article Title Repeated Here for Test</h3>
          </div>
          <div class="martech-card">
            <a class="martech-base-link" href="/content/article/Same-Article/uuid-1/"></a>
            <h3 data-testid="title">Same Article Title Repeated Here for Test</h3>
          </div>
        </body></html>
      `;

      const result = parseArticleListing(html);
      expect(result.length).toBe(1);
    });

    it("respects maxResults", () => {
      const cards = Array.from({ length: 20 }, (_, i) =>
        `<div class="martech-card">
          <a class="martech-base-link" href="/content/article/Article-${i}/uuid-${i}/"></a>
          <h3 data-testid="title">Article Number ${i} About Pokemon Decks and Strategy</h3>
        </div>`,
      ).join("");
      const html = `<html><body>${cards}</body></html>`;

      const result = parseArticleListing(html, 5);
      expect(result.length).toBe(5);
    });

    it("skips articles with short titles", () => {
      const html = `
        <html><body>
          <div class="martech-card">
            <a class="martech-base-link" href="/content/article/Short/uuid-short/"></a>
            <h3 data-testid="title">Hi</h3>
          </div>
        </body></html>
      `;

      const result = parseArticleListing(html);
      expect(result.length).toBe(0);
    });
  });

  describe("extractArticleBody", () => {
    it("extracts body text from article HTML", () => {
      const html = `
        <html><body>
          <nav>Nav content</nav>
          <article>
            <h1>My Great Article</h1>
            <p>This is the article body with important content about Pokemon TCG strategy.</p>
            <p>Second paragraph with more details about deck building.</p>
          </article>
          <footer>Footer stuff</footer>
        </body></html>
      `;

      const result = extractArticleBody(html);
      expect(result.bodyText).toContain("important content");
      expect(result.bodyText).toContain("deck building");
      expect(result.bodyText).not.toContain("Nav content");
      expect(result.bodyText).not.toContain("Footer stuff");
      expect(result.wordCount).toBeGreaterThan(10);
    });

    it("extracts author from byline", () => {
      const html = `
        <html><body>
          <article>
            <div class="author-byline">by John Smith</div>
            <p>Article content here about competitive Pokemon TCG decks and strategy.</p>
          </article>
        </body></html>
      `;

      const result = extractArticleBody(html);
      expect(result.author).toBe("John Smith");
    });

    it("returns undefined author when no byline found", () => {
      const html = `
        <html><body>
          <article><p>Just content with no author attribution anywhere in the page.</p></article>
        </body></html>
      `;

      const result = extractArticleBody(html);
      expect(result.author).toBeUndefined();
    });
  });
});
