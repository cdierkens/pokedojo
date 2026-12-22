import { describe, expect, it } from "vitest";

import { extractArticleBody, mapCategory, parseArticleListing } from "./scraper.js";

// --- Fixtures ---

const LISTING_HTML = `
<html><body>
  <a href="https://pokemoncard.io/article-search">Articles</a>
  <a href="https://pokemoncard.io/article/pokemon-monthly-meta-report-may-2026">
    Meta Report
    Pokémon Monthly Meta Report - May 2026
    Welcome to the PokemonCard monthly meta report for Pokémon....
    Genesis
    ·
    May 31, 2026
    240
  </a>
  <a href="https://pokemoncard.io/article/30th-celebration-set-revealed">
    Card Reveal
    '30th Celebration' Set Revealed with New Futuristic Rare Card!
    It's time to celebrate!
    arelios
    ·
    Jun 04, 2026
    139
  </a>
  <a href="https://pokemoncard.io/article/site-update-gifs-comment-images">
    Site News
    Site Update: GIFs, Comment Images, and More!
    A few new site updates have recently gone out
    Genesis
    ·
    Jun 04, 2026
    61
  </a>
  <a href="https://pokemoncard.io/article/pokemon-pack-simulator-updates">
    Product
    Pokémon Pack Simulator Updates
    Our Pack Sim has received some extensive updates!
    Genesis
    ·
    Apr 08, 2026
    688
  </a>
  <a href="https://pokemoncard.io/article/tournament-results-euic-2026">
    Tournament Result
    Tournament Results: EUIC 2026
    The European International Championships have concluded!
    Genesis
    ·
    Mar 15, 2026
    500
  </a>
</body></html>
`;

const ARTICLE_HTML = `
<html><body>
  <nav>Site Navigation</nav>
  <main>
    <div class="author">Genesis</div>
    <article>
      <h1>Pokémon Monthly Meta Report - May 2026</h1>
      <p>Welcome to the PokemonCard monthly meta report for Pokémon.
      The month is May 2026, so let's look at the tournament variants,
      card usage, and tech trends shaping the format.</p>
      <h2>Top Meta Variants</h2>
      <p>This month Dragapult ex led our meta tier list with 17.06% weighted usage.</p>
    </article>
  </main>
  <footer>Footer content</footer>
</body></html>
`;

// --- Tests ---

describe("pokemoncard.io scraper", () => {
  describe("parseArticleListing", () => {
    it("extracts articles from listing HTML", () => {
      const articles = parseArticleListing(LISTING_HTML);

      expect(articles.length).toBeGreaterThanOrEqual(3);
      expect(articles[0]).toEqual({
        author: "Genesis",
        category: "meta-analysis",
        publishedAt: "2026-05-31",
        slug: "pokemon-monthly-meta-report-may-2026",
        title: "Pokémon Monthly Meta Report - May 2026",
        url: "https://pokemoncard.io/article/pokemon-monthly-meta-report-may-2026",
      });
    });

    it("maps Card Reveal to set-reveal category", () => {
      const articles = parseArticleListing(LISTING_HTML);
      const reveal = articles.find((a) => a.slug === "30th-celebration-set-revealed");

      expect(reveal?.category).toBe("set-reveal");
    });

    it("maps Tournament Result to tournament-results", () => {
      const articles = parseArticleListing(LISTING_HTML);
      const tournament = articles.find((a) => a.slug === "tournament-results-euic-2026");

      expect(tournament?.category).toBe("tournament-results");
    });

    it("filters out Site News category", () => {
      const articles = parseArticleListing(LISTING_HTML);
      const siteNews = articles.find((a) => a.slug === "site-update-gifs-comment-images");

      expect(siteNews).toBeUndefined();
    });

    it("filters out Product category", () => {
      const articles = parseArticleListing(LISTING_HTML);
      const product = articles.find((a) => a.slug === "pokemon-pack-simulator-updates");

      expect(product).toBeUndefined();
    });

    it("skips article-search links", () => {
      const articles = parseArticleListing(LISTING_HTML);
      const search = articles.find((a) => a.slug === "search" || a.url.includes("article-search"));

      expect(search).toBeUndefined();
    });

    it("respects maxResults", () => {
      const articles = parseArticleListing(LISTING_HTML, 2);

      expect(articles).toHaveLength(2);
    });

    it("deduplicates by slug", () => {
      const dupeHtml = `
        <html><body>
          <a href="https://pokemoncard.io/article/same-article">
            Meta Report
            Same Article Title
            snippet
            Author
            ·
            Jun 01, 2026
            100
          </a>
          <a href="https://pokemoncard.io/article/same-article">
            Meta Report
            Same Article Title
            snippet
            Author
            ·
            Jun 01, 2026
            100
          </a>
        </body></html>
      `;
      const articles = parseArticleListing(dupeHtml);

      expect(articles).toHaveLength(1);
    });

    it("returns undefined publishedAt when the listing date is missing or impossible", () => {
      const html = `
        <html><body>
          <a href="https://pokemoncard.io/article/missing-date-article">
            Meta Report
            Missing Date Article Title
            snippet
            Author
            ·
            100
          </a>
          <a href="https://pokemoncard.io/article/impossible-date-article">
            Meta Report
            Impossible Date Article Title
            snippet
            Author
            ·
            Feb 30, 2026
            100
          </a>
        </body></html>
      `;
      const articles = parseArticleListing(html);

      expect(articles.map((a) => a.publishedAt)).toEqual([undefined, undefined]);
    });

    it("prefers the date line after the separator over a date in the snippet", () => {
      const html = `
        <html><body>
          <a href="https://pokemoncard.io/article/snippet-date-article">
            Meta Report
            Snippet Date Article Title
            Results from the Jun 5, 2026 Regional...
            Author
            ·
            Jul 12, 2026
            100
          </a>
        </body></html>
      `;
      const articles = parseArticleListing(html);

      expect(articles[0]?.publishedAt).toBe("2026-07-12");
    });

    it("ignores a snippet date when the metadata date is missing or impossible", () => {
      const html = `
        <html><body>
          <a href="https://pokemoncard.io/article/snippet-only-date">
            Meta Report
            Snippet Only Date Title
            Results from the Jun 5, 2026 Regional...
            Author
            ·
            100
          </a>
          <a href="https://pokemoncard.io/article/snippet-and-impossible-date">
            Meta Report
            Snippet And Impossible Date Title
            Results from the Jun 5, 2026 Regional...
            Author
            ·
            Feb 30, 2026
            100
          </a>
        </body></html>
      `;
      const articles = parseArticleListing(html);

      expect(articles.map((a) => a.publishedAt)).toEqual([undefined, undefined]);
    });

    it("uses the time datetime attribute when the visible text is relative", () => {
      const html = `
        <html><body>
          <a href="https://pokemoncard.io/article/relative-time-article">
            Meta Report
            Relative Time Article Title
            snippet
            Author
            ·
            <time datetime="2026-12-21T12:39:43.000000Z">13 hours ago</time>
            100
          </a>
        </body></html>
      `;
      const articles = parseArticleListing(html);

      expect(articles[0]?.publishedAt).toBe("2026-12-21");
    });
  });

  describe("extractArticleBody", () => {
    it("extracts body text from article HTML", () => {
      const result = extractArticleBody(ARTICLE_HTML);

      expect(result.bodyText).toContain("monthly meta report");
      expect(result.bodyText).toContain("Dragapult ex");
      expect(result.wordCount).toBeGreaterThan(20);
    });

    it("strips nav and footer content", () => {
      const result = extractArticleBody(ARTICLE_HTML);

      expect(result.bodyText).not.toContain("Site Navigation");
      expect(result.bodyText).not.toContain("Footer content");
    });

    it("extracts author when present", () => {
      const result = extractArticleBody(ARTICLE_HTML);

      expect(result.author).toBe("Genesis");
    });
  });

  describe("mapCategory", () => {
    it("maps Meta Report to meta-analysis", () => {
      expect(mapCategory("Meta Report")).toBe("meta-analysis");
    });

    it("maps Meta Snapshot to meta-analysis", () => {
      expect(mapCategory("Meta Snapshot")).toBe("meta-analysis");
    });

    it("maps Tournament Result to tournament-results", () => {
      expect(mapCategory("Tournament Result")).toBe("tournament-results");
    });

    it("maps Card Reveal to set-reveal", () => {
      expect(mapCategory("Card Reveal")).toBe("set-reveal");
    });

    it("maps Article to strategy", () => {
      expect(mapCategory("Article")).toBe("strategy");
    });

    it("defaults unknown categories to news", () => {
      expect(mapCategory("Unknown Thing")).toBe("news");
    });
  });
});
