import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import { scrapeLatestArticles } from "./pokebeach.js";

const DATED_HOMEPAGE_HTML = `
<html><body>
  <article>
    <h2><a href="https://www.pokebeach.com/2026/12/december-first-article" rel="bookmark">December First Article Title</a></h2>
    <ul class="entry-meta"><li><a href="https://www.pokebeach.com/2026/12/december-first-article" rel="bookmark">Dec 1, 2026 at 9:00 AM</a></li></ul>
  </article>
  <article>
    <h2><a href="https://www.pokebeach.com/2026/12/mid-december-article-title" rel="bookmark">Mid December Article Title</a></h2>
    <ul class="entry-meta"><li><a href="https://www.pokebeach.com/2026/12/mid-december-article-title" rel="bookmark">Dec 16, 2026 at 6:00 PM</a></li></ul>
  </article>
  <article>
    <h2><a href="https://www.pokebeach.com/2026/12/late-december-article-title" rel="bookmark">Late December Article Title</a></h2>
    <ul class="entry-meta"><li><a href="https://www.pokebeach.com/2026/12/late-december-article-title" rel="bookmark">Dec 21, 2026 at 11:38 AM</a></li></ul>
  </article>
</body></html>
`;

const UNDATED_HOMEPAGE_HTML = `
<html><body>
  <a href="https://www.pokebeach.com/2026/05/best-decks-for-format">Best Decks for the Current Format — Strategy Guide</a>
</body></html>
`;

describe("scrapeLatestArticles", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses the real publication day from the listing for several days in one month", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve(DATED_HOMEPAGE_HTML) })),
    );

    const items = await Effect.runPromise(scrapeLatestArticles());

    expect(items.map((item) => item.publishedAt)).toEqual([
      "2026-12-01",
      "2026-12-16",
      "2026-12-21",
    ]);
  });

  it("omits articles without a listing date instead of inventing one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve(UNDATED_HOMEPAGE_HTML) })),
    );

    const items = await Effect.runPromise(scrapeLatestArticles());

    expect(items).toEqual([]);
  });

  it("filters undated articles before applying maxResults", async () => {
    const html = `
      <html><body>
        <article>
          <h2><a href="https://www.pokebeach.com/2026/12/undated-article" rel="bookmark">Undated Article Title</a></h2>
        </article>
        <article>
          <h2><a href="https://www.pokebeach.com/2026/12/dated-first" rel="bookmark">Dated First Article Title</a></h2>
          <ul class="entry-meta"><li><a href="https://www.pokebeach.com/2026/12/dated-first" rel="bookmark">Dec 16, 2026</a></li></ul>
        </article>
        <article>
          <h2><a href="https://www.pokebeach.com/2026/12/dated-second" rel="bookmark">Dated Second Article Title</a></h2>
          <ul class="entry-meta"><li><a href="https://www.pokebeach.com/2026/12/dated-second" rel="bookmark">Dec 21, 2026</a></li></ul>
        </article>
      </body></html>
    `;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve(html) })),
    );

    const items = await Effect.runPromise(scrapeLatestArticles({ maxResults: 2 }));

    expect(items.map((item) => item.sourceItemId)).toEqual(["dated-first", "dated-second"]);
  });
});
