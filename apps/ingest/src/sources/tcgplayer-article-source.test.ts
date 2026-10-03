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

describe("makeTcgplayerArticleSource discover", () => {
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
