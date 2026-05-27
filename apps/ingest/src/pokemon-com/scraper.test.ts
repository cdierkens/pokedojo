import { describe, expect, it } from "vitest";

import { extractSlug, inferCategory, parseNewsPage } from "./scraper.js";

// --- Fixture: realistic Pokemon.com news listing HTML ---

const FIXTURE_HTML = `
<html><body>
<div class="news-list">
  <div class="clear">
    <ul>
      <li>
        <a href="/us/pokemon-news/new-expansion-revealed-for-pokemon-tcg">
          <div class="content-block">
            <div class="news-article">
              <img src="https://assets.pokemon.com/static2/article/img1.jpg" alt="New Expansion" />
              <div class="news-wrapper">
                <div class="date-and-tags">
                  <p class="date">May 20, 2026</p>
                  <p class="tags">Trading Card Game</p>
                </div>
                <h3>New Expansion Revealed for Pokémon TCG</h3>
                <p class="hidden-mobile">The newest expansion brings exciting new cards to the game.</p>
              </div>
            </div>
          </div>
        </a>
      </li>
      <li>
        <a href="/us/pokemon-news/2026-pokemon-world-championships-details">
          <div class="content-block">
            <div class="news-article">
              <img src="/static2/article/img2.jpg" alt="Worlds 2026" />
              <div class="news-wrapper">
                <div class="date-and-tags">
                  <p class="date">May 18, 2026</p>
                  <p class="tags">Play! Pokémon</p>
                </div>
                <h3>2026 Pokémon World Championships Details Announced</h3>
                <p class="hidden-mobile">Get ready for the biggest competitive event of the year.</p>
              </div>
            </div>
          </div>
        </a>
      </li>
      <li>
        <a href="/us/pokemon-news/updated-ban-list-june-2026">
          <div class="content-block">
            <div class="news-article">
              <div class="news-wrapper">
                <div class="date-and-tags">
                  <p class="date">May 15, 2026</p>
                  <p class="tags">Rules &amp; Resources</p>
                </div>
                <h3>Updated Ban List — June 2026 Regulation Changes</h3>
                <p class="hidden-mobile">Several cards have been added to the ban list effective June 1.</p>
              </div>
            </div>
          </div>
        </a>
      </li>
      <li>
        <a href="/us/pokemon-news/pikachu-plush-collection">
          <div class="content-block">
            <div class="news-article">
              <div class="news-wrapper">
                <div class="date-and-tags">
                  <p class="date">May 12, 2026</p>
                  <p class="tags">Pokémon</p>
                </div>
                <h3>New Pikachu Plush Collection Available Now</h3>
                <p class="hidden-mobile">Adorable new plush toys featuring Pikachu in various outfits.</p>
              </div>
            </div>
          </div>
        </a>
      </li>
    </ul>
  </div>
</div>
</body></html>
`;

// --- Tests ---

describe("pokemon-com/scraper", () => {
  describe("parseNewsPage", () => {
    it("parses articles from listing HTML", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles).toHaveLength(4);
    });

    it("extracts title, URL, summary, and date correctly", () => {
      const articles = parseNewsPage(FIXTURE_HTML);
      const first = articles[0];

      expect(first.title).toBe("New Expansion Revealed for Pokémon TCG");
      expect(first.url).toBe("https://www.pokemon.com/us/pokemon-news/new-expansion-revealed-for-pokemon-tcg");
      expect(first.summary).toBe("The newest expansion brings exciting new cards to the game.");
      expect(first.publishedAt).toBe("2026-05-20");
    });

    it("resolves absolute image URLs", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles[0].imageUrl).toBe("https://assets.pokemon.com/static2/article/img1.jpg");
    });

    it("resolves relative image URLs", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles[1].imageUrl).toBe("https://www.pokemon.com/static2/article/img2.jpg");
    });

    it("handles missing images gracefully", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles[2].imageUrl).toBeUndefined();
    });

    it("categorizes articles based on content", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles[0].category).toBe("set-reveal"); // "Revealed" in title
      expect(articles[1].category).toBe("event-announcement"); // "World Championships"
      expect(articles[2].category).toBe("rules-update"); // "Ban List" + "Regulation"
      expect(articles[3].category).toBe("news"); // generic
    });

    it("extracts slugs from URLs", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles[0].slug).toBe("new-expansion-revealed-for-pokemon-tcg");
      expect(articles[1].slug).toBe("2026-pokemon-world-championships-details");
    });

    it("deduplicates articles with the same URL", () => {
      const htmlWithDupe = FIXTURE_HTML.replace(
        "</ul>",
        `<li>
          <a href="/us/pokemon-news/new-expansion-revealed-for-pokemon-tcg">
            <div class="content-block"><div class="news-article">
              <div class="news-wrapper">
                <div class="date-and-tags"><p class="date">May 20, 2026</p><p class="tags">TCG</p></div>
                <h3>New Expansion Revealed for Pokémon TCG</h3>
                <p class="hidden-mobile">Dupe</p>
              </div>
            </div></div>
          </a>
        </li></ul>`,
      );

      const articles = parseNewsPage(htmlWithDupe);
      const expansionArticles = articles.filter(
        (a) => a.slug === "new-expansion-revealed-for-pokemon-tcg",
      );
      expect(expansionArticles).toHaveLength(1);
    });

    it("returns empty array for empty HTML", () => {
      expect(parseNewsPage("<html><body></body></html>")).toEqual([]);
    });

    it("skips items without titles", () => {
      const htmlNoTitle = `
        <div class="news-list"><ul>
          <li><a href="/us/pokemon-news/no-title">
            <div class="content-block"><div class="news-article">
              <div class="news-wrapper">
                <div class="date-and-tags"><p class="date">May 1, 2026</p></div>
                <h3></h3>
              </div>
            </div></div>
          </a></li>
        </ul></div>
      `;
      expect(parseNewsPage(htmlNoTitle)).toEqual([]);
    });
  });

  describe("extractSlug", () => {
    it("extracts last path segment from URL", () => {
      expect(extractSlug("https://www.pokemon.com/us/pokemon-news/my-article")).toBe("my-article");
    });

    it("returns input for invalid URLs", () => {
      expect(extractSlug("not-a-url")).toBe("not-a-url");
    });
  });

  describe("inferCategory", () => {
    it("detects rules-update", () => {
      expect(inferCategory("Updated Ban List", "Rules")).toBe("rules-update");
      expect(inferCategory("New Regulation Mark F", "")).toBe("rules-update");
    });

    it("detects event-announcement", () => {
      expect(inferCategory("World Championships 2026", "Play! Pokémon")).toBe("event-announcement");
      expect(inferCategory("Regional Tournament Results", "")).toBe("event-announcement");
    });

    it("detects set-reveal", () => {
      expect(inferCategory("New Cards Revealed", "TCG")).toBe("set-reveal");
      expect(inferCategory("Upcoming Expansion Details", "")).toBe("set-reveal");
    });

    it("defaults to news", () => {
      expect(inferCategory("Pikachu is cute", "General")).toBe("news");
    });

    it("detects strategy from URL", () => {
      expect(inferCategory("Build a Lucario Deck", "TCG", "https://www.pokemon.com/us/strategy/build-a-lucario-deck")).toBe("strategy");
    });

    it("falls back to keyword logic when no strategy URL", () => {
      expect(inferCategory("New Expansion Revealed", "TCG", "https://www.pokemon.com/us/pokemon-news/new-expansion")).toBe("set-reveal");
    });
  });

  describe("parseNewsPage — strategy page", () => {
    const STRATEGY_HTML = `
    <html><body>
    <div class="news-list-featured" data-size="2">
      <div class="clear">
        <ul>
          <li>
            <a href="/us/strategy/build-mega-lucario-deck">
              <div class="content-block content-block-full">
                <div class="news-article">
                  <img src="https://assets.pokemon.com/img/strategy1.png" alt="Mega Lucario" />
                  <div class="news-wrapper">
                    <div class="date-and-tags">
                      <p class="date">May 25, 2026</p>
                      <p class="tags">Trading Card Game</p>
                    </div>
                    <h3>Build a Mega Lucario ex Deck</h3>
                    <p>Master the fighting type with this competitive deck list.</p>
                  </div>
                </div>
              </div>
            </a>
          </li>
        </ul>
      </div>
    </div>
    <div class="news-list">
      <div class="clear">
        <ul>
          <li>
            <a href="/us/strategy/top-five-cards-chaos-rising">
              <div class="content-block content-block-full">
                <div class="news-article">
                  <img src="/img/strategy2.png" alt="Top Five" />
                  <div class="news-wrapper">
                    <div class="date-and-tags">
                      <p class="date">May 27, 2026</p>
                      <p class="tags">Trading Card Game</p>
                    </div>
                    <h3>Top Five Cards from Chaos Rising</h3>
                    <p>Xander Pero breaks down the best pulls.</p>
                  </div>
                </div>
              </div>
            </a>
          </li>
          <li>
            <a href="/us/strategy?articleType=strategy&articleTopic=trading-card-game">
              <div class="content-block"><div class="news-article">
                <div class="news-wrapper"><h3>Filter Link</h3></div>
              </div></div>
            </a>
          </li>
        </ul>
      </div>
    </div>
    </body></html>
    `;

    it("parses articles from strategy page (featured + list)", () => {
      const articles = parseNewsPage(STRATEGY_HTML);
      expect(articles).toHaveLength(2);
    });

    it("categorizes strategy articles as 'strategy'", () => {
      const articles = parseNewsPage(STRATEGY_HTML);
      expect(articles[0].category).toBe("strategy");
      expect(articles[1].category).toBe("strategy");
    });

    it("extracts slug from strategy URLs", () => {
      const articles = parseNewsPage(STRATEGY_HTML);
      expect(articles[0].slug).toBe("build-mega-lucario-deck");
      expect(articles[1].slug).toBe("top-five-cards-chaos-rising");
    });

    it("skips filter/category links with query params", () => {
      const articles = parseNewsPage(STRATEGY_HTML);
      const filterArticle = articles.find((a) => a.title === "Filter Link");
      expect(filterArticle).toBeUndefined();
    });
  });
});
