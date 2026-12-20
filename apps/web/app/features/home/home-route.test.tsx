import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import Index from "~/routes/_index";

const ARTICLES = [
  {
    category: "Strategy",
    description: "Newest article description.",
    publishedAt: "2026-03-01",
    slug: "newest-article",
    title: "Newest Article",
  },
  {
    category: "Events",
    description: "Second article description.",
    publishedAt: "2026-02-01",
    slug: "second-article",
    title: "Second Article",
  },
  {
    category: "Fundamentals",
    description: "Third article description.",
    publishedAt: "2026-01-01",
    slug: "third-article",
    title: "Third Article",
  },
];

function renderHome(recentArticles: typeof ARTICLES = ARTICLES) {
  const Stub = createRoutesStub([
    {
      Component: Index,
      loader: () => ({ recentArticles }),
      path: "/",
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("home route", () => {
  it("shows player-facing hero links and the three live Toolbelt cards", async () => {
    renderHome();
    await screen.findByRole("heading", { level: 1 });

    const toolbeltHero = screen.getByRole("link", { name: /Explore the Toolbelt/i });
    expect(toolbeltHero).toHaveAttribute("href", "/toolbelt");
    const academyHero = screen.getByRole("link", { name: /Start with the Academy/i });
    expect(academyHero).toHaveAttribute("href", "/academy");

    const cardSearch = screen.getByRole("link", { name: /Card Search/i });
    expect(cardSearch).toHaveAttribute("href", "/toolbelt/card-search");
    expect(within(cardSearch).getByText(/healers, energy accelerators, disruption/i)).toBeInTheDocument();

    const deckCheck = screen.getByRole("link", { name: /Deck Legality Check/i });
    expect(deckCheck).toHaveAttribute("href", "/toolbelt/deck-check");
    expect(within(deckCheck).getByText(/Standard-legal/i)).toBeInTheDocument();

    const workshop = screen.getByRole("link", { name: /Deck Workshop/i });
    expect(workshop).toHaveAttribute("href", "/toolbelt/workshop");
    expect(within(workshop).getByText(/review pasted PTCG Live game logs/i)).toBeInTheDocument();
  });

  it("names and links Academy, Articles, Newsletter, and Toolbelt in main content", async () => {
    renderHome();
    await screen.findByRole("heading", { level: 1 });

    const surfaces = screen.getByRole("region", { name: /More from PokeDojo/i });
    expect(within(surfaces).getByRole("link", { name: /Academy/i })).toHaveAttribute("href", "/academy");
    expect(within(surfaces).getByRole("link", { name: /Articles/i })).toHaveAttribute("href", "/articles");
    expect(within(surfaces).getByRole("link", { name: /Newsletter/i })).toHaveAttribute("href", "/newsletter");
    expect(within(surfaces).getByRole("link", { name: /Toolbelt/i })).toHaveAttribute("href", "/toolbelt");
  });

  it("renders Dojo Dispatch signup copy and a labelled email form", async () => {
    renderHome();
    await screen.findByRole("heading", { level: 1 });

    const signup = screen.getByRole("region", { name: /Get the Dojo Dispatch/i });
    expect(within(signup).getByLabelText(/email address/i)).toHaveAttribute("type", "email");
    expect(within(signup).getByRole("button", { name: /subscribe/i })).toBeInTheDocument();
    expect(within(signup).getByText(/weekly email/i)).toBeInTheDocument();
    expect(within(signup).getByText(/by subscribing, you confirm/i)).toBeInTheDocument();
    expect(within(signup).getByText(/every issue includes an unsubscribe link/i)).toBeInTheDocument();
    expect(within(signup).queryByText(/waitlist/i)).not.toBeInTheDocument();
  });

  it("does not render waitlist, Archive, coming-soon, future Dojo, or flag-gated copy and links", async () => {
    renderHome();
    await screen.findByRole("heading", { level: 1 });

    expect(screen.queryByText(/waitlist/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/The Archive/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/coming soon/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\bDojo\b(?!\s+Dispatch)/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Deck Health Audit/i)).not.toBeInTheDocument();

    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).not.toContain("/toolbelt/deck-audit");
    expect(hrefs).not.toContain("/dojo");
    expect(hrefs).not.toContain("/gyms");
  });

  it("renders article previews in order and makes homepage links focusable", async () => {
    renderHome();
    await screen.findByRole("heading", { level: 1 });

    const articles = screen.getByRole("region", { name: /Latest articles/i });
    expect(within(articles).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "Newest Article",
      "Second Article",
      "Third Article",
    ]);

    const articlesRegion = screen.getByRole("region", { name: /Latest articles/i });
    const surfacesRegion = screen.getByRole("region", { name: /More from PokeDojo/i });

    expect(within(articlesRegion).getByRole("link", { name: /Newest Article/i })).toHaveAttribute(
      "href",
      "/articles/newest-article",
    );

    const user = userEvent.setup();
    const tabTo = async (link: HTMLElement) => {
      let reached = false;
      for (let i = 0; i < 20 && !reached; i += 1) {
        await user.tab();
        reached = document.activeElement === link;
      }
      expect(reached).toBe(true);
    };

    for (const link of [
      screen.getByRole("link", { name: /Explore the Toolbelt/i }),
      screen.getByRole("link", { name: /Card Search/i }),
      within(surfacesRegion).getByRole("link", { name: /Academy/i }),
      within(articlesRegion).getByRole("link", { name: /Newest Article/i }),
    ]) {
      await tabTo(link);
      expect(link).toHaveFocus();
      expect(link.className).toMatch(/focus-visible:ring-2/);
    }
  });

  it("renders an explicit empty state when there are no articles", async () => {
    renderHome([]);
    await screen.findByRole("heading", { level: 1 });

    const articles = screen.getByRole("region", { name: /Latest articles/i });
    expect(within(articles).getByRole("heading", { name: /No articles yet/i })).toBeInTheDocument();
    expect(within(articles).getByText(/New strategy articles will appear here/i)).toBeInTheDocument();
    expect(within(articles).queryAllByRole("link")).toHaveLength(0);
  });
});
