import { render, screen, within } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { newsletterSignupAction } from "~/features/newsletter/newsletter-signup-action.server";
import ArticleDetail, { action as articleDetailAction } from "~/routes/articles.$slug";
import ArticlesIndex, { action as articlesIndexAction } from "~/routes/articles._index";

function articleLoaderData(overrides: Record<string, unknown> = {}) {
  return {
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
    ...overrides,
  };
}

function expectFollows(earlier: HTMLElement, later: HTMLElement) {
  expect(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
}

function expectSignupForm() {
  const signup = screen.getByRole("region", { name: /Get the Dojo Dispatch/i });
  expect(within(signup).getByLabelText(/email address/i)).toHaveAttribute("type", "email");
  expect(within(signup).getByRole("button", { name: /subscribe/i })).toBeInTheDocument();
  return signup;
}

describe("article newsletter signup placement", () => {
  it("wires the shared signup action on article routes", () => {
    expect(articlesIndexAction).toBe(newsletterSignupAction);
    expect(articleDetailAction).toBe(newsletterSignupAction);
  });

  it("renders the signup form after a populated article grid", async () => {
    const Stub = createRoutesStub([
      {
        Component: ArticlesIndex,
        loader: () => ({
          articles: [
            {
              category: "Strategy",
              description: "Article description.",
              publishedAt: "2026-12-01",
              slug: "test-article",
              title: "Test Article",
            },
          ],
        }),
        path: "/articles",
      },
    ]);

    render(<Stub initialEntries={["/articles"]} />);
    const heading = await screen.findByRole("heading", { level: 1 });
    const articleLink = screen.getByRole("link", { name: /Test Article/i });
    const signup = expectSignupForm();

    expectFollows(heading, articleLink);
    expectFollows(articleLink, signup);
  });

  it("renders the signup form after the empty article state", async () => {
    const Stub = createRoutesStub([
      {
        Component: ArticlesIndex,
        loader: () => ({ articles: [] }),
        path: "/articles",
      },
    ]);

    render(<Stub initialEntries={["/articles"]} />);
    const emptyState = await screen.findByRole("heading", { name: "No Articles Yet" });
    const signup = expectSignupForm();

    expectFollows(emptyState, signup);
  });

  it("renders the signup form after the article body and before the back link", async () => {
    const Stub = createRoutesStub([
      {
        Component: ArticleDetail,
        loader: () => articleLoaderData(),
        path: "/articles/:slug",
      },
    ]);

    render(<Stub initialEntries={["/articles/test-article"]} />);
    await screen.findByRole("heading", { level: 1 });

    const body = screen.getByText("Article body.");
    const signup = expectSignupForm();
    const backLinks = screen.getAllByRole("link", { name: /back to articles/i });
    const bottomBack = backLinks[backLinks.length - 1];
    expect(bottomBack).toBeDefined();
    if (!bottomBack) return;

    expectFollows(body, signup);
    expectFollows(signup, bottomBack);
  });
});
