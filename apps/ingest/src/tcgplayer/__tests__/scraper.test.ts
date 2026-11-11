import { describe, expect, it } from "vitest";

import { extractArticleBody, parseArticleListing } from "../scraper.js";

const card = (args: {
  readonly author?: string;
  readonly date?: string;
  readonly slug: string;
  readonly title: string;
  readonly uuid: string;
}): string => `
  <div data-testid="GridCard__GridArticleCard">
    <span>
      <a data-testid="OnEnterNavigateCard__BaseLink" href="/content/article/${args.slug}/${args.uuid}/">
        <div class="martech-card">
          <h2 data-testid="GridCard__GridArticleCard__title">${args.title}</h2>
        </div>
        <div class="martech-card__footer">
          <span data-testid="GridCard__GridArticleCard__author">${args.author ?? "Natalie Millar"}</span>
          <p data-testid="GridCard__GridArticleCard__date">${args.date ?? "Nov 11, 2026"}</p>
        </div>
      </a>
    </span>
  </div>
`;

describe("tcgplayer/scraper", () => {
  describe("parseArticleListing", () => {
    it("extracts articles from the Content SPA listing", () => {
      const html = `
        <html><body>
          ${card({ author: "John Smith", date: "Jun 5, 2026", slug: "Best-Decks-For-June", title: "Best Decks for June 2026 Standard Format", uuid: "abc-123-uuid" })}
          ${card({ author: "Jane Doe", date: "Jun 4, 2026", slug: "Price-Spikes-This-Week", title: "Price Spikes This Week in Pokemon TCG", uuid: "def-456-uuid" })}
          ${card({ author: "Bob Lee", date: "Jun 3, 2026", slug: "Charizard-Deck-Guide", title: "Complete Charizard ex Deck Guide for Beginners", uuid: "ghi-789-uuid" })}
        </body></html>
      `;

      const result = parseArticleListing(html);

      // Should skip the price article
      expect(result.length).toBe(2);
      expect(result[0].title).toContain("Best Decks");
      expect(result[0].uuid).toBe("abc-123-uuid");
      expect(result[0].url).toBe("https://www.tcgplayer.com/content/article/Best-Decks-For-June/abc-123-uuid/");
      expect(result[0].author).toBe("John Smith");
      expect(result[0].publishedAt).toBe("2026-06-05");
      expect(result[1].title).toContain("Charizard");
    });

    it("builds canonical www content URLs", () => {
      const html = `
        <html><body>
          ${card({ slug: "My-Deck-Guide", title: "My Amazing Deck Guide for Worlds 2026", uuid: "some-uuid-here" })}
        </body></html>
      `;

      const result = parseArticleListing(html);
      expect(result[0].url).toBe("https://www.tcgplayer.com/content/article/My-Deck-Guide/some-uuid-here/");
    });

    it("finds the author when the name sits beside the author marker", () => {
      const html = `
        <html><body>
          <div data-testid="GridCard__GridArticleCard">
            <a data-testid="OnEnterNavigateCard__BaseLink" href="/content/article/X/uuid-x/">
              <h2 data-testid="GridCard__GridArticleCard__title">A Long Enough Title For This Test</h2>
            </a>
            <div class="martech-author">
              <a data-testid="RouterLink__BaseLink"><span data-testid="GridCard__GridArticleCard__author"></span></a>
              <span class="author-name">Natalie Millar</span>
            </div>
            <p data-testid="GridCard__GridArticleCard__date">Nov 11, 2026</p>
          </div>
        </body></html>
      `;

      const result = parseArticleListing(html);
      expect(result[0].author).toBe("Natalie Millar");
    });

    it("still parses the legacy Infinite listing markup", () => {
      const html = `
        <html><body>
          <div>
            <a data-testid="on-enter-navigate-card__base-link" href="/content/article/Legacy-Guide/legacy-uuid/"></a>
            <h3 data-testid="title">Legacy Listing Format Still Supported</h3>
            <span data-testid="author">Old Author</span>
            <time data-testid="date">Jun 5, 2026</time>
          </div>
        </body></html>
      `;

      const result = parseArticleListing(html);
      expect(result.length).toBe(1);
      expect(result[0].title).toBe("Legacy Listing Format Still Supported");
      expect(result[0].author).toBe("Old Author");
    });

    it("skips price drops round-ups", () => {
      const html = `
        <html><body>
          ${card({ slug: "Biggest-Price-Drops", title: "The Biggest Price Drops in Pokémon This Week - 11/11/2026", uuid: "prices-1" })}
          ${card({ slug: "Deck-Guide", title: "Dragapult ex Deck Guide for Delta Reign", uuid: "decks-1" })}
        </body></html>
      `;

      const result = parseArticleListing(html);
      expect(result.map((a) => a.uuid)).toEqual(["decks-1"]);
    });

    it("deduplicates by UUID", () => {
      const html = `
        <html><body>
          ${card({ slug: "Same-Article", title: "Same Article Title Repeated Here for Test", uuid: "uuid-1" })}
          ${card({ slug: "Same-Article", title: "Same Article Title Repeated Here for Test", uuid: "uuid-1" })}
        </body></html>
      `;

      const result = parseArticleListing(html);
      expect(result.length).toBe(1);
    });

    it("respects maxResults", () => {
      const cards = Array.from({ length: 20 }, (_, i) =>
        card({ slug: `Article-${i}`, title: `Article Number ${i} About Pokemon Decks and Strategy`, uuid: `uuid-${i}` }),
      ).join("");
      const html = `<html><body>${cards}</body></html>`;

      const result = parseArticleListing(html, 5);
      expect(result.length).toBe(5);
    });

    it("skips articles with short titles", () => {
      const html = `
        <html><body>
          ${card({ slug: "Short", title: "Hi", uuid: "uuid-short" })}
        </body></html>
      `;

      const result = parseArticleListing(html);
      expect(result.length).toBe(0);
    });
  });

  describe("extractArticleBody", () => {
    it("prefers the Content SPA article body", () => {
      const html = `
        <html><body>
          <nav>Nav content</nav>
          <article>
            <h1>My Great Article</h1>
            <div data-testid="ArticlePageGrid__ArticleBody">
              <p>This is the article body with important content about Pokemon TCG strategy.</p>
              <p>Second paragraph with more details about deck building.</p>
            </div>
            <aside>Latest in Pokémon: unrelated related content</aside>
          </article>
          <footer>Footer stuff</footer>
        </body></html>
      `;

      const result = extractArticleBody(html);
      expect(result.bodyText).toContain("important content");
      expect(result.bodyText).toContain("deck building");
      expect(result.bodyText).not.toContain("Nav content");
      expect(result.bodyText).not.toContain("Footer stuff");
      expect(result.bodyText).not.toContain("unrelated related content");
      expect(result.wordCount).toBeGreaterThan(10);
    });

    it("falls back to the article element", () => {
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
      expect(result.bodyText).not.toContain("Nav content");
      expect(result.bodyText).not.toContain("Footer stuff");
    });

    it("extracts the author from the Content SPA byline", () => {
      const html = `
        <html><body>
          <article>
            <span data-testid="ArticlePageGrid__AuthorBioSmall__author-name">Natalie Millar</span>
            <div data-testid="ArticlePageGrid__ArticleBody">
              <p>Article content here about competitive Pokemon TCG decks and strategy.</p>
            </div>
          </article>
        </body></html>
      `;

      const result = extractArticleBody(html);
      expect(result.author).toBe("Natalie Millar");
    });

    it("extracts author from a legacy byline", () => {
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
