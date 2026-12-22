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

const HOMEPAGE_HTML_WITH_DATES = `
<html>
<body>
  <article id="post-1">
    <h2><a href="https://www.pokebeach.com/2026/12/december-first-article" rel="bookmark">December First Article Title</a></h2>
    <ul class="entry-meta">
      <li><a href="https://www.pokebeach.com/2026/12/december-first-article" rel="bookmark">Dec 1, 2026 at 9:00 AM</a></li>
    </ul>
  </article>
  <article id="post-2">
    <h2><a href="https://www.pokebeach.com/2026/12/mid-december-article-title" rel="bookmark">Announcing the Dec 21, 2026 Ban List</a></h2>
    <ul class="entry-meta">
      <li><a href="https://www.pokebeach.com/2026/12/mid-december-article-title" rel="bookmark">Dec 16, 2026 at 6:00 PM</a></li>
    </ul>
  </article>
  <article id="post-3">
    <h2><a href="https://www.pokebeach.com/2026/12/late-december-article-title" rel="bookmark">Late December Article Title</a></h2>
    <ul class="entry-meta">
      <li><a href="https://www.pokebeach.com/2026/12/late-december-article-title" rel="bookmark">Dec 21, 2026 at 11:38 AM</a></li>
    </ul>
  </article>
  <article id="post-4">
    <h2><a href="https://www.pokebeach.com/2026/12/time-element-article-title" rel="bookmark">Time Element Article Title</a></h2>
    <ul class="entry-meta">
      <li><time datetime="2026-12-17T12:00:00Z">December 17, 2026</time></li>
    </ul>
  </article>
</body>
</html>
`;

const ARTICLE_HTML = `
<html>
<head>
  <meta property="article:published_time" content="2026-12-16T18:00:42+00:00">
  <title>New Cards Revealed — PokeBeach</title>
</head>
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

const ARTICLE_HTML_WITHOUT_DATE = `
<html>
<head><title>New Cards Revealed — PokeBeach</title></head>
<body>
  <article>
    <p>Article content without any publication date metadata at all.</p>
  </article>
</body>
</html>
`;

function articleHtmlWithPublishedTime(content: string): string {
  return `<html><head><meta property="article:published_time" content="${content}"></head><body><article><p>Body</p></article></body></html>`;
}

// --- Tests ---

describe("parseArticleListing", () => {
  it("extracts articles with correct fields", () => {
    const articles = parseArticleListing(HOMEPAGE_HTML, 20);
    expect(articles).toHaveLength(5);

    expect(articles[0]).toEqual({
      category: "set-reveal",
      publishedAt: undefined,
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

  it("returns undefined when listing has no article date", () => {
    const articles = parseArticleListing(HOMEPAGE_HTML, 20);
    expect(articles[0].publishedAt).toBeUndefined();
    expect(articles[2].publishedAt).toBeUndefined();
  });

  it("returns undefined when listing date is an impossible calendar date", () => {
    const html = `
      <html><body>
        <article>
          <h2><a href="https://www.pokebeach.com/2026/12/impossible-date-article" rel="bookmark">Impossible Date Article Title</a></h2>
          <ul class="entry-meta">
            <li><a href="https://www.pokebeach.com/2026/12/impossible-date-article" rel="bookmark">Feb 30, 2026 at 9:00 AM</a></li>
          </ul>
        </article>
      </body></html>
    `;
    const articles = parseArticleListing(html, 20);
    expect(articles).toHaveLength(1);
    expect(articles[0]?.slug).toBe("impossible-date-article");
    expect(articles[0]?.publishedAt).toBeUndefined();
  });

  it("falls back to time text when the datetime attribute is empty or unparseable", () => {
    const html = `
      <html><body>
        <article>
          <h2><a href="https://www.pokebeach.com/2026/12/empty-datetime-article" rel="bookmark">Empty Datetime Article Title</a></h2>
          <ul class="entry-meta">
            <li><time datetime="">Dec 21, 2026</time></li>
          </ul>
        </article>
        <article>
          <h2><a href="https://www.pokebeach.com/2026/12/offsetless-datetime-article" rel="bookmark">Offsetless Datetime Article Title</a></h2>
          <ul class="entry-meta">
            <li><time datetime="2026-12-21T11:38:00">Dec 21, 2026</time></li>
          </ul>
        </article>
      </body></html>
    `;
    const articles = parseArticleListing(html, 20);
    expect(articles.map((a) => a.publishedAt)).toEqual(["2026-12-21", "2026-12-21"]);
  });

  it("fills the date from a later duplicate slug when the first anchor is undated", () => {
    const html = `
      <html><body>
        <nav>
          <a href="https://www.pokebeach.com/2026/12/duplicate-slug-article">Duplicate Slug Article Title In Nav</a>
        </nav>
        <article>
          <h2><a href="https://www.pokebeach.com/2026/12/duplicate-slug-article" rel="bookmark">Duplicate Slug Article Title In Listing</a></h2>
          <ul class="entry-meta">
            <li><a href="https://www.pokebeach.com/2026/12/duplicate-slug-article" rel="bookmark">Dec 16, 2026 at 6:00 PM</a></li>
          </ul>
        </article>
      </body></html>
    `;
    const articles = parseArticleListing(html, 20);
    expect(articles).toHaveLength(1);
    expect(articles[0]?.publishedAt).toBe("2026-12-16");
  });

  it("parses the real publication day from the listing for several days in one month", () => {
    const articles = parseArticleListing(HOMEPAGE_HTML_WITH_DATES, 20);
    expect(articles.map((a) => a.publishedAt)).toEqual([
      "2026-12-01",
      "2026-12-16",
      "2026-12-21",
      "2026-12-17",
    ]);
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

  it("extracts publishedAt from article page metadata", () => {
    const result = extractArticleBody(ARTICLE_HTML);
    expect(result.publishedAt).toBe("2026-12-16T18:00:42.000Z");
  });

  it("parses publishedAt for several days in one month", () => {
    expect(extractArticleBody(articleHtmlWithPublishedTime("2026-12-01T18:00:00+00:00")).publishedAt)
      .toBe("2026-12-01T18:00:00.000Z");
    expect(extractArticleBody(articleHtmlWithPublishedTime("2026-12-16T18:00:42+00:00")).publishedAt)
      .toBe("2026-12-16T18:00:42.000Z");
    expect(extractArticleBody(articleHtmlWithPublishedTime("2026-12-21T11:38:00-08:00")).publishedAt)
      .toBe("2026-12-21T19:38:00.000Z");
  });

  it("returns undefined publishedAt when article metadata is missing", () => {
    expect(extractArticleBody(ARTICLE_HTML_WITHOUT_DATE).publishedAt).toBeUndefined();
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
