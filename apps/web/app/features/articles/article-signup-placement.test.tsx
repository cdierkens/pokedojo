import { render, screen, within } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { newsletterSignupAction } from "~/features/newsletter/newsletter-signup-action.server";
import ArticleDetail, { action as articleDetailAction } from "~/routes/articles.$slug";
import ArticlesIndex, { action as articlesIndexAction } from "~/routes/articles._index";

function expectSignupForm() {
  const signup = screen.getByRole("region", { name: /Get the Dojo Dispatch/i });
  expect(within(signup).getByLabelText(/email address/i)).toHaveAttribute("type", "email");
  expect(within(signup).getByRole("button", { name: /subscribe/i })).toBeInTheDocument();
}

describe("article newsletter signup placement", () => {
  it("wires the shared signup action on article routes", () => {
    expect(articlesIndexAction).toBe(newsletterSignupAction);
    expect(articleDetailAction).toBe(newsletterSignupAction);
  });

  it("renders the signup form on the article index", async () => {
    const Stub = createRoutesStub([
      {
        Component: ArticlesIndex,
        loader: () => ({ articles: [] }),
        path: "/articles",
      },
    ]);

    render(<Stub initialEntries={["/articles"]} />);
    await screen.findByRole("heading", { level: 1 });

    expectSignupForm();
  });

  it("renders the signup form on an article page", async () => {
    const Stub = createRoutesStub([
      {
        Component: ArticleDetail,
        loader: () => ({
          article: {
            category: "Strategy",
            content: "Article body.",
            description: "Article description.",
            publishedAt: "2026-12-01",
            slug: "test-article",
            title: "Test Article",
          },
          decklistCards: {},
          decklistError: null,
        }),
        path: "/articles/:slug",
      },
    ]);

    render(<Stub initialEntries={["/articles/test-article"]} />);
    await screen.findByRole("heading", { level: 1 });

    expectSignupForm();
  });
});
