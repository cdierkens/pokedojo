import { describe, expect, it } from "vitest";

import { extractArticleBody, inferCategory, parseArticleListing } from "./scraper.js";

// --- Fixtures ---

const HOMEPAGE_HTML = `
<html>
<head><title>PokeBeach</title></head>
<body>
  <nav><a href="https://www.pokebeach.com/">Home</a></nav>
  <main>
    <a href="https://www.pokebeach.com/2026/05/new-cards-revealed-from-upcoming-set">
      New Cards Revealed from Upcoming Set — Exclusive First Look
    </a>
    <a href="https://www.pokebeach.com/2026/05/regional-tournament-results-portland">
      Regional Tournament Results from Portland — Top 8 Decklists
    </a>
    <a href="https://www.pokebeach.com/2026/04/best-meta-decks-for-current-format">
      Best Meta Decks for the Current Format — Strategy Guide
    </a>
    <a href="https://www.pokebeach.com/2026/04/pokemon-announces-new-event-schedule">
      Pokemon Announces New Event Schedule for 2026 Season
    </a>
    <a href="https://www.pokebeach.com/2026/04/rule-changes-effective-next-month">
      Rule Changes Effective Next Month — Updated Errata List
    </a>
    <!-- Duplicate should be skipped -->
    <a href="https://www.pokebeach.com/2026/05/new-cards-revealed-from-upcoming-set">
      New Cards Revealed from Upcoming Set — Exclusive First Look
    </a>
    <!-- Short text should be skipped -->
    <a href="https://www.pokebeach.com/2026/05/some-article">Short</a>
    <!-- Hash link should be skipped -->
    <a href="https://www.pokebeach.com/2026/05/some-article#comments">
      Full Article Title With Hash Link
    </a>
    <!-- Non-article link -->
    <a href="https://www.pokebeach.com/about">About Us Page Link Title</a>
  </main>
</body>
</html>
`;

const ARTICLE_HTML = `
<html>
<head><title>New Cards Revealed — PokeBeach</title></head>
<body>
  <nav><a href="/">Home</a></nav>
  <header><h1>PokeBeach</h1></header>
  <article>
    <div class="byline">By <span class="author">WaterPokemonMaster</span></div>
    <p>The Pokemon Company has revealed several new cards from the upcoming expansion set.
    These cards include powerful new GX and VSTAR Pokemon that are sure to shake up the
    competitive meta game. Let's take a look at what's coming.</p>
    <p>First up we have a new Charizard ex that features a devastating attack dealing 330
    damage. This card is going to be a game-changer for fire-type decks.</p>
    <p>Next we see a Mewtwo VSTAR with an ability that lets you draw cards until you have
    six in hand. Combined with its powerful Psychic attack, this card will be a staple
    in many competitive decks.</p>
  </article>
  <aside class="sidebar">Related Posts</aside>
  <footer>Copyright 2026</footer>
  <script>analytics();</script>
</body>
</html>
`;

// --- Tests ---

describe("parseArticleListing", () => {
  it("extracts articles with correct fields", () => {
    const articles = parseArticleListing(HOMEPAGE_HTML, 20);
    expect(articles).toHaveLength(5);

    expect(articles[0]).toEqual({
      category: "set-reveal",
      publishedAt: "2026-05-01",
      slug: "new-cards-revealed-from-upcoming-set",
      title: "New Cards Revealed from Upcoming Set — Exclusive First Look",
      url: "https://www.pokebeach.com/2026/05/new-cards-revealed-from-upcoming-set",
    });
  });

  it("deduplicates by slug", () => {
    const articles = parseArticleListing(HOMEPAGE_HTML, 20);
    const slugs = articles.map((a) => a.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("skips short text links", () => {
    const articles = parseArticleListing(HOMEPAGE_HTML, 20);
    const titles = articles.map((a) => a.title);
    expect(titles).not.toContain("Short");
  });

  it("skips hash links", () => {
    const articles = parseArticleListing(HOMEPAGE_HTML, 20);
    const urls = articles.map((a) => a.url);
    expect(urls.every((u) => !u.includes("#"))).toBe(true);
  });

  it("respects maxResults", () => {
    const articles = parseArticleListing(HOMEPAGE_HTML, 2);
    expect(articles).toHaveLength(2);
  });

  it("extracts date from URL path", () => {
    const articles = parseArticleListing(HOMEPAGE_HTML, 20);
    expect(articles[0].publishedAt).toBe("2026-05-01");
    expect(articles[2].publishedAt).toBe("2026-04-01");
  });
});

describe("extractArticleBody", () => {
  it("extracts body text from article HTML", () => {
    const result = extractArticleBody(ARTICLE_HTML);
    expect(result.bodyText).toContain("Pokemon Company has revealed");
    expect(result.bodyText).toContain("Charizard ex");
    expect(result.bodyText).toContain("Mewtwo VSTAR");
  });

  it("strips nav, sidebar, footer, and script content", () => {
    const result = extractArticleBody(ARTICLE_HTML);
    expect(result.bodyText).not.toContain("Related Posts");
    expect(result.bodyText).not.toContain("Copyright 2026");
    expect(result.bodyText).not.toContain("analytics()");
  });

  it("extracts author from byline", () => {
    const result = extractArticleBody(ARTICLE_HTML);
    expect(result.author).toBe("WaterPokemonMaster");
  });

  it("counts words correctly", () => {
    const result = extractArticleBody(ARTICLE_HTML);
    expect(result.wordCount).toBeGreaterThan(50);
    expect(result.wordCount).toBeLessThan(200);
  });

  it("handles HTML with no article element", () => {
    const minimal = `<html><body><p>Hello world content here for testing purposes and verification</p></body></html>`;
    const result = extractArticleBody(minimal);
    expect(result.bodyText).toContain("Hello world");
    expect(result.wordCount).toBeGreaterThan(0);
  });
});

describe("inferCategory", () => {
  it("detects set reveals", () => {
    expect(inferCategory("New Cards Revealed from Upcoming Set")).toBe("set-reveal");
    expect(inferCategory("Secret Rare Charizard Spotted")).toBe("set-reveal");
  });

  it("detects tournament results", () => {
    expect(inferCategory("Regional Tournament Results Portland")).toBe("tournament-results");
    expect(inferCategory("NAIC Day 1 Recap")).toBe("tournament-results");
  });

  it("detects strategy content", () => {
    expect(inferCategory("Best Meta Decks for Standard")).toBe("strategy");
    expect(inferCategory("Why Charizard ex Is Broken")).toBe("strategy");
    expect(inferCategory("Top Deck Choices This Month")).toBe("strategy");
  });

  it("detects rules updates", () => {
    expect(inferCategory("Rule Changes Effective Next Month")).toBe("rules-update");
    expect(inferCategory("New Ban List Announced")).toBe("rules-update");
    expect(inferCategory("Card Errata Updated")).toBe("rules-update");
  });

  it("detects event announcements", () => {
    expect(inferCategory("Pokemon Announces New Event Schedule")).toBe("event-announcement");
    expect(inferCategory("New Convention Dates Released")).toBe("event-announcement");
  });

  it("defaults to news", () => {
    expect(inferCategory("PokeBeach Is Hiring")).toBe("news");
    expect(inferCategory("Interview with Game Designer")).toBe("news");
  });
});
