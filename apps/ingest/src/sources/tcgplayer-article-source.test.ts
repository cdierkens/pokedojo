import { Effect, Either } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { BrowserScraper } from "../browser-scrape.js";

import { NavigationError } from "../browser-scrape.js";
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

describe("makeTcgplayerArticleSource discover", () => {
  it("scrapes the canonical listing and maps cards to work units", async () => {
    const source = makeTcgplayerArticleSource({ bqIngest: mockBqIngest, browserScraper: listingScraper });

    const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

    expect(listingScraper.scrapeWithContext).toHaveBeenCalledWith(
      "tcgplayer",
      "https://www.tcgplayer.com/content/pokemon/articles/",
      { waitForSelector: "[data-testid='GridCard__GridArticleCard']" },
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
