import { describe, expect, it } from "vitest";

import { selectRecentArticles } from "./home-articles";

describe("selectRecentArticles", () => {
  it("orders articles by publishedAt descending and caps them at three", () => {
    const articles = [
      { id: "oldest", publishedAt: "2026-01-01" },
      { id: "newest", publishedAt: "2026-04-01" },
      { id: "third", publishedAt: "2026-02-01" },
      { id: "second", publishedAt: "2026-03-01" },
    ];

    expect(selectRecentArticles(articles).map((article) => article.id)).toEqual([
      "newest",
      "second",
      "third",
    ]);
  });

  it("returns an empty list when there are no articles", () => {
    expect(selectRecentArticles([])).toEqual([]);
  });
});
