import { describe, expect, it } from "vitest";

import { extractSlug, inferCategory, parseNewsPage } from "./scraper.js";

// --- Fixture: realistic Pokemon.com news listing HTML (2026-07 redesign) ---

const FIXTURE_HTML = `
<html><body>
<main>
  <article class="tile_Tile__BeLcQ">
    <div class="tile_TileMedia__10bUH">
      <img src="https://mcdn.pokemon.com/image/upload/img1.png" alt="New Expansion" />
    </div>
    <div class="tile_TileBody__bt4Bq">
      <li class="pillar-label_PillarLabel__2SGkb"><span>Trading Card Game</span></li>
      <a href="/us/news/new-expansion-revealed-for-pokemon-tcg">New Expansion Revealed for Pokémon TCG</a>
      <p>The newest expansion brings exciting new cards to the game.</p>
      <p>May 20, 2026</p>
    </div>
  </article>
  <article class="tile_Tile__BeLcQ">
    <div class="tile_TileMedia__10bUH">
      <img src="https://mcdn.pokemon.com/image/upload/img2.png" alt="Worlds 2026" />
    </div>
    <div class="tile_TileBody__bt4Bq">
      <li class="pillar-label_PillarLabel__2SGkb"><span>Play! Pokémon</span></li>
      <a href="/us/news/2026-pokemon-world-championships-details">2026 Pokémon World Championships Details Announced</a>
      <p>Get ready for the biggest competitive event of the year.</p>
      <p>May 18, 2026</p>
    </div>
  </article>
  <article class="tile_Tile__BeLcQ">
    <div class="tile_TileBody__bt4Bq">
      <li class="pillar-label_PillarLabel__2SGkb"><span>Trading Card Game</span></li>
      <a href="/us/play-pokemon/about/mega-evolution/updated-ban-list-june-2026">Updated Ban List — June 2026 Regulation Changes</a>
      <p>Several cards have been added to the ban list effective June 1.</p>
      <p>May 15, 2026</p>
    </div>
  </article>
  <article class="tile_Tile__BeLcQ">
    <div class="tile_TileBody__bt4Bq">
      <li class="pillar-label_PillarLabel__2SGkb"><span>Pokémon</span></li>
      <a href="/us/news/pikachu-plush-collection">New Pikachu Plush Collection Available Now</a>
      <p>Adorable new plush toys featuring Pikachu in various outfits.</p>
      <p>May 12, 2026</p>
    </div>
  </article>
</main>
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
      expect(first.url).toBe("https://www.pokemon.com/us/news/new-expansion-revealed-for-pokemon-tcg");
      expect(first.summary).toBe("The newest expansion brings exciting new cards to the game.");
      expect(first.publishedAt).toBe("2026-05-20");
    });

    it("resolves absolute image URLs", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles[0].imageUrl).toBe("https://mcdn.pokemon.com/image/upload/img1.png");
    });

    it("uses image from tile media", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles[1].imageUrl).toBe("https://mcdn.pokemon.com/image/upload/img2.png");
    });

    it("handles missing images gracefully", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles[2].imageUrl).toBeUndefined();
    });

    it("categorizes articles based on content", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles[0].category).toBe("set-reveal"); // "Revealed" in title
      expect(articles[1].category).toBe("event-announcement"); // "World Championships"
      expect(articles[2].category).toBe("rules-update"); // /play-pokemon/ URL
      expect(articles[3].category).toBe("news"); // generic
    });

    it("extracts slugs from URLs", () => {
      const articles = parseNewsPage(FIXTURE_HTML);

      expect(articles[0].slug).toBe("new-expansion-revealed-for-pokemon-tcg");
      expect(articles[1].slug).toBe("2026-pokemon-world-championships-details");
    });

    it("deduplicates articles with the same URL", () => {
      const htmlWithDupe = FIXTURE_HTML.replace(
        "</main>",
        `<article class="tile_Tile__BeLcQ">
          <div class="tile_TileBody__bt4Bq">
            <a href="/us/news/new-expansion-revealed-for-pokemon-tcg">New Expansion Revealed for Pokémon TCG</a>
            <p>Dupe</p>
          </div>
        </article></main>`,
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
        <article class="tile_Tile__BeLcQ">
          <div class="tile_TileBody__bt4Bq">
            <a href="/us/news/no-title"></a>
          </div>
        </article>
      `;
      expect(parseNewsPage(htmlNoTitle)).toEqual([]);
    });
  });

  describe("extractSlug", () => {
    it("extracts last path segment from URL", () => {
      expect(extractSlug("https://www.pokemon.com/us/news/my-article")).toBe("my-article");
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

    it("detects rules-update from play-pokemon URL", () => {
      expect(inferCategory("Pitch Black Rule Changes", "Trading Card Game", "https://www.pokemon.com/us/play-pokemon/about/mega-evolution/rule-changes")).toBe("rules-update");
    });

    it("detects event-announcement", () => {
      expect(inferCategory("World Championships 2026", "Play! Pokémon")).toBe("event-announcement");
      expect(inferCategory("Regional Tournament Results", "")).toBe("event-announcement");
    });

    it("detects set-reveal", () => {
      expect(inferCategory("New Cards Revealed", "TCG")).toBe("set-reveal");
      expect(inferCategory("Upcoming Expansion Details", "")).toBe("set-reveal");
    });

    it("detects tcg-news", () => {
      expect(inferCategory("Product Release July 2026", "Trading Card Game")).toBe("tcg-news");
      expect(inferCategory("Build a Beedrill ex Deck", "")).toBe("tcg-news");
    });

    it("defaults to news", () => {
      expect(inferCategory("Pikachu is cute", "General")).toBe("news");
    });

    it("detects strategy from features URL", () => {
      expect(inferCategory("Build a Lucario Deck", "TCG", "https://www.pokemon.com/us/features/build-a-lucario-deck")).toBe("strategy");
    });

    it("falls back to keyword logic when no features URL", () => {
      expect(inferCategory("New Expansion Revealed", "TCG", "https://www.pokemon.com/us/news/new-expansion")).toBe("set-reveal");
    });
  });

  describe("parseNewsPage — features page", () => {
    const FEATURES_HTML = `
    <html><body>
    <main>
      <article class="promo-row_PromoRow__uDHdC">
        <div class="tile_TileMedia__10bUH">
          <img src="https://mcdn.pokemon.com/image/upload/strategy1.png" alt="Mega Lucario" />
        </div>
        <div class="tile_TileBody__bt4Bq">
          <li class="pillar-label_PillarLabel__2SGkb"><span>Trading Card Game</span></li>
          <a href="/us/features/build-mega-lucario-deck">Build a Mega Lucario ex Deck</a>
          <p>Master the fighting type with this competitive deck list.</p>
          <p>May 25, 2026</p>
        </div>
      </article>
      <article class="tile_Tile__BeLcQ">
        <div class="tile_TileMedia__10bUH">
          <img src="https://mcdn.pokemon.com/image/upload/strategy2.png" alt="Top Five" />
        </div>
        <div class="tile_TileBody__bt4Bq">
          <li class="pillar-label_PillarLabel__2SGkb"><span>Trading Card Game</span></li>
          <a href="/us/features/top-five-cards-chaos-rising">Top Five Cards from Chaos Rising</a>
          <p>Xander Pero breaks down the best pulls.</p>
          <p>May 27, 2026</p>
        </div>
      </article>
    </main>
    </body></html>
    `;

    it("parses articles from features page", () => {
      const articles = parseNewsPage(FEATURES_HTML);
      expect(articles).toHaveLength(2);
    });

    it("categorizes features articles as 'strategy'", () => {
      const articles = parseNewsPage(FEATURES_HTML);
      expect(articles[0].category).toBe("strategy");
      expect(articles[1].category).toBe("strategy");
    });

    it("extracts slug from features URLs", () => {
      const articles = parseNewsPage(FEATURES_HTML);
      expect(articles[0].slug).toBe("build-mega-lucario-deck");
      expect(articles[1].slug).toBe("top-five-cards-chaos-rising");
    });
  });
});
