import { Effect, Either } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { BrowserScraper } from "../browser-scrape.js";

import { NavigationError } from "../browser-scrape.js";
import { CARD_CONTAINER_SELECTOR } from "../tcgplayer/scraper.js";
import { makeTcgplayerArticleSource } from "./tcgplayer-article-source.js";

const mockBqIngest: BigQueryIngest = {
  appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
};

// Shape of the error Playwright throws when waitForSelector times out.
const playwrightTimeout = Object.assign(
  new Error("page.waitForSelector: Timeout 30000ms exceeded."),
  { name: "TimeoutError" },
);

const failingScraper: BrowserScraper = {
  scrapeMultiple: vi.fn(() => Effect.succeed([])),
  scrapeWithContext: vi.fn((_site: string, url: string) =>
    Effect.fail(new NavigationError({ page: "title=Access denied", reason: playwrightTimeout, url })),
  ),
};

const listingHtml = `
  <html><body>
    <div data-testid="GridCard__GridArticleCard">
      <span>
        <a data-testid="OnEnterNavigateCard__BaseLink" href="/content/article/Deck-Guide/uuid-1/">
          <h2 data-testid="GridCard__GridArticleCard__title">Dragapult ex Deck Guide</h2>
          <span data-testid="GridCard__GridArticleCard__author">Natalie Millar</span>
          <p data-testid="GridCard__GridArticleCard__date">Nov 11, 2026</p>
        </a>
      </span>
    </div>
  </body></html>
`;

const listingScraper: BrowserScraper = {
  scrapeMultiple: vi.fn(() => Effect.succeed([])),
  scrapeWithContext: vi.fn((_site: string, url: string) =>
    Effect.succeed({ html: listingHtml, statusCode: 200, url }),
  ),
};

const articleHtml = `
  <html><body>
    <nav>Nav content</nav>
    <article>
      <span data-testid="ArticlePageGrid__AuthorBioSmall__author-name">Natalie Millar</span>
      <div data-testid="ArticlePageGrid__ArticleBody">
        <p>${"Dragapult deck strategy and matchup advice. ".repeat(30)}</p>
      </div>
    </article>
    <footer>Footer stuff</footer>
  </body></html>
`;

const articleScraper: BrowserScraper = {
  scrapeMultiple: vi.fn(() => Effect.succeed([])),
  scrapeWithContext: vi.fn((_site: string, url: string) =>
    Effect.succeed({ html: articleHtml, statusCode: 200, url }),
  ),
};

describe("makeTcgplayerArticleSource discover", () => {
  it("scrapes the canonical listing and maps cards to work units", async () => {
    const source = makeTcgplayerArticleSource({ bqIngest: mockBqIngest, browserScraper: listingScraper });

    const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

    // The wait selector and the parser must name the same DOM node; both read
    // the shared constant so a rename cannot make discovery wait successfully
    // while the parser returns zero rows.
    expect(listingScraper.scrapeWithContext).toHaveBeenCalledWith(
      "tcgplayer",
      "https://www.tcgplayer.com/content/pokemon/articles/",
      { waitForSelector: CARD_CONTAINER_SELECTOR },
    );
    expect(units).toEqual([
      {
        id: "uuid-1",
        metadata: {
          author: "Natalie Millar",
          category: "strategy",
          publishedAt: "2026-11-11",
          title: "Dragapult ex Deck Guide",
          url: "https://www.tcgplayer.com/content/article/Deck-Guide/uuid-1/",
        },
      },
    ]);
  });

  it("reports the underlying browser failure instead of [object Object]", async () => {
    const source = makeTcgplayerArticleSource({ bqIngest: mockBqIngest, browserScraper: failingScraper });

    const result = await Effect.runPromise(Effect.either(source.discover({ lastRun: null, params: {} })));

    expect(Either.isLeft(result)).toBe(true);
    const message = Either.isLeft(result) ? result.left.message : "";
    expect(message).not.toContain("[object Object]");
    expect(message).toContain("Timeout 30000ms exceeded");
    expect(message).toContain("Access denied");
  });
});

describe("makeTcgplayerArticleSource work", () => {
  it("fails the unit when the discovery metadata carries no article URL", async () => {
    const bqIngest: BigQueryIngest = {
      appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
    };
    const source = makeTcgplayerArticleSource({ bqIngest, browserScraper: articleScraper });

    const result = await Effect.runPromise(Effect.either(source.work(
      { id: "uuid-1", metadata: { title: "Dragapult ex Deck Guide" } },
      { runId: "run-123", source: "tcgplayer-articles" },
    )));

    expect(Either.isLeft(result)).toBe(true);
    expect(Either.isLeft(result) ? result.left.message : "").toContain("Missing article URL");
    expect(bqIngest.appendItems).not.toHaveBeenCalled();
  });

  it("writes published_at null when the listing card had no parseable date", async () => {
    const bqIngest: BigQueryIngest = {
      appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
    };
    const source = makeTcgplayerArticleSource({ bqIngest, browserScraper: articleScraper });

    await Effect.runPromise(source.work(
      {
        id: "uuid-2",
        metadata: {
          title: "Dragapult ex Deck Guide",
          url: "https://www.tcgplayer.com/content/article/Deck-Guide/uuid-2/",
        },
      },
      { runId: "run-123", source: "tcgplayer-articles" },
    ));

    expect(bqIngest.appendItems).toHaveBeenCalledTimes(1);
    const row = vi.mocked(bqIngest.appendItems).mock.calls[0][0][0];
    expect(row?.published_at).toBeNull();
    expect(row?.row_id).toBe("tcgplayer:article:uuid-2");
  });

  it("writes published_at null for malformed, impossible, or offset-less metadata dates", async () => {
    for (const publishedAt of ["not-a-date", "2026-02-30", "2026-12-17T12:00:00"]) {
      const bqIngest: BigQueryIngest = {
        appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
      };
      const source = makeTcgplayerArticleSource({ bqIngest, browserScraper: articleScraper });

      await Effect.runPromise(source.work(
        {
          id: "uuid-3",
          metadata: {
            publishedAt,
            title: "Dragapult ex Deck Guide",
            url: "https://www.tcgplayer.com/content/article/Deck-Guide/uuid-3/",
          },
        },
        { runId: "run-123", source: "tcgplayer-articles" },
      ));

      const row = vi.mocked(bqIngest.appendItems).mock.calls[0][0][0];
      expect(row?.published_at).toBeNull();
    }
  });
});
