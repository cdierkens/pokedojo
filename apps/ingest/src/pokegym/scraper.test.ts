import { describe, expect, it } from "vitest";

import { extractArticleBody, inferCategory, parseRssFeed } from "./scraper.js";

const FIXTURE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
  xmlns:content="http://purl.org/rss/1.0/modules/content/"
  xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
  <title>The PokeGym</title>
  <link>https://pokegym.net</link>
  <item>
    <title>ME: Pitch Black FAQs</title>
    <link>https://pokegym.net/2026/07/03/me-pitch-black-faqs/</link>
    <dc:creator><![CDATA[PokePop]]></dc:creator>
    <pubDate>Fri, 03 Jul 2026 19:54:46 +0000</pubDate>
    <category><![CDATA[Prerelease FAQs]]></category>
    <category><![CDATA[Professor News]]></category>
    <guid isPermaLink="false">https://pokegym.net/?p=1222</guid>
    <description><![CDATA[Prereleases are starting.]]></description>
    <content:encoded><![CDATA[
      <p>Q. Does Ancient Bulwark prevent damage?</p>
      <p>A. No. Detailed ruling text here.</p>
    ]]></content:encoded>
  </item>
  <item>
    <title>Regional Tournament Recap</title>
    <link>https://pokegym.net/2026/06/15/regional-tournament-recap/</link>
    <dc:creator><![CDATA[Author2]]></dc:creator>
    <pubDate>Sun, 15 Jun 2026 12:00:00 +0000</pubDate>
    <category><![CDATA[Tournaments]]></category>
    <content:encoded><![CDATA[<p>Results and analysis.</p>]]></content:encoded>
  </item>
  <item>
    <title>No link item</title>
    <content:encoded><![CDATA[<p>Should be skipped.</p>]]></content:encoded>
  </item>
</channel>
</rss>`;

describe("parseRssFeed", () => {
  it("parses RSS items into discovered articles", () => {
    const articles = parseRssFeed(FIXTURE_RSS, 20);
    expect(articles).toHaveLength(2);

    const [first, second] = articles;
    expect(first.slug).toBe("me-pitch-black-faqs");
    expect(first.title).toBe("ME: Pitch Black FAQs");
    expect(first.url).toBe("https://pokegym.net/2026/07/03/me-pitch-black-faqs/");
    expect(first.author).toBe("PokePop");
    expect(first.publishedAt).toBe("2026-07-03");
    expect(first.tags).toEqual(["Prerelease FAQs", "Professor News"]);
    expect(first.category).toBe("rules-update");
    expect(first.bodyHtml).toContain("Ancient Bulwark");

    expect(second.slug).toBe("regional-tournament-recap");
    expect(second.category).toBe("tournament-results");
  });

  it("skips items missing a link", () => {
    const articles = parseRssFeed(FIXTURE_RSS, 20);
    expect(articles.every((a) => a.url.length > 0)).toBe(true);
  });

  it("respects maxResults", () => {
    const articles = parseRssFeed(FIXTURE_RSS, 1);
    expect(articles).toHaveLength(1);
  });

  it("deduplicates by slug", () => {
    const dup = FIXTURE_RSS.replace(
      "<title>Regional Tournament Recap</title>",
      "<title>Dup</title>",
    ).replace(
      "https://pokegym.net/2026/06/15/regional-tournament-recap/",
      "https://pokegym.net/2026/07/03/me-pitch-black-faqs/",
    );
    const articles = parseRssFeed(dup, 20);
    expect(articles).toHaveLength(1);
  });
});

describe("extractArticleBody", () => {
  it("extracts clean text and word count from HTML", () => {
    const { bodyText, wordCount } = extractArticleBody(
      "<div><p>Hello world.</p><p>Another line.</p></div>",
    );
    expect(bodyText).toBe("Hello world. Another line.");
    expect(wordCount).toBe(4);
  });

  it("strips scripts and share widgets", () => {
    const { bodyText } = extractArticleBody(
      '<p>Real content.</p><script>evil()</script><div class="sharedaddy">Share this</div>',
    );
    expect(bodyText).toBe("Real content.");
  });
});

describe("inferCategory", () => {
  it("maps FAQ/ruling titles to rules-update", () => {
    expect(inferCategory("ME: Pitch Black FAQs", [])).toBe("rules-update");
    expect(inferCategory("Erratum for Card X", [])).toBe("rules-update");
  });

  it("uses RSS categories when title is generic", () => {
    expect(inferCategory("Update", ["Prerelease FAQs"])).toBe("rules-update");
  });

  it("falls back to news", () => {
    expect(inferCategory("Some post", ["Uncategorized"])).toBe("news");
  });
});
