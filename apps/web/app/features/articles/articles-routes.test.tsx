import { render, screen } from "@testing-library/react";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const cardSearchState = vi.hoisted(() => {
  const calls: { collectorNumber: string; setCode: string }[][] = [];
  return { calls };
});

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Effect: EffectModule, Layer } = await import("effect");
  return {
    ...actual,
    CardSearchLive: Layer.succeed(
      actual.CardSearch,
      actual.CardSearch.of({
        getByDocId: () => EffectModule.succeed(null),
        getByRef: () => EffectModule.succeed(null),
        getByRefs: (refs) => {
          cardSearchState.calls.push([...refs]);
          return EffectModule.succeed([]);
        },
        listStandard: () => EffectModule.succeed([]),
        searchByToken: () => EffectModule.succeed([]),
        searchByTokens: () => EffectModule.succeed([]),
      }),
    ),
  };
});

const { default: ArticlesIndex, loader: articlesLoader, meta: articlesMeta } = await import(
  "~/routes/articles._index"
);
const {
  default: ArticleDetail,
  loader: articleLoader,
  meta: articleMeta,
} = await import("~/routes/articles.$slug");

function renderArticle() {
  const Stub = createRoutesStub([
    {
      Component: ArticleDetail,
      HydrateFallback: () => null,
      loader: () => ({
        article: {
          category: "Strategy",
          content: "Plain article body.",
          description: "A test article description.",
          publishedAt: "2026-07-04",
          slug: "sample-article",
          title: "Sample Article",
        },
        decklistCards: {},
        decklistError: null,
      }),
      path: "/articles/:slug",
    },
  ]);
  return render(<Stub initialEntries={["/articles/sample-article"]} />);
}

function renderArticles(
  articles: readonly {
    category: string;
    description: string;
    publishedAt: string;
    slug: string;
    title: string;
  }[],
) {
  const Stub = createRoutesStub([
    {
      Component: ArticlesIndex,
      HydrateFallback: () => null,
      loader: () => ({ articles }),
      path: "/articles",
    },
  ]);
  return render(<Stub initialEntries={["/articles"]} />);
}

function routeArgs(request: Request, params: Record<string, string> = {}) {
  return {
    context: new RouterContextProvider(),
    params,
    pattern: "/articles",
    request,
    url: new URL(request.url),
  };
}

beforeEach(() => {
  cardSearchState.calls = [];
});

describe("articles routes", () => {
  it("loads real articles newest first with frontmatter metadata", async () => {
    const result = await articlesLoader(
      routeArgs(new Request("https://pokedojo.pro/articles")),
    );

    const articles = result.data.articles;
    expect(articles.length).toBeGreaterThan(0);
    expect(articles.find((article) => article.slug === "deck-building-basics")).toEqual({
      category: "Game Fundamentals",
      description:
        "Fundamental deck building theory — consistency cards, search, draw supporters, Energy counts, and attacker selection.",
      publishedAt: "2026-05-19",
      slug: "deck-building-basics",
      title: "Deck Building Basics",
    });
    for (let i = 1; i < articles.length; i += 1) {
      expect(articles[i - 1]?.publishedAt >= articles[i]?.publishedAt).toBe(true);
    }
  });

  it("renders article cards linking to detail pages and shows the empty state", async () => {
    const { unmount } = renderArticles([
      {
        category: "Strategy",
        description: "A test article description.",
        publishedAt: "2026-07-04",
        slug: "sample-article",
        title: "Sample Article",
      },
    ]);

    expect(
      await screen.findByRole("heading", { level: 1, name: /The Articles\./i }),
    ).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Sample Article/i });
    expect(link).toHaveAttribute("href", "/articles/sample-article");
    expect(screen.getByText("Strategy")).toBeInTheDocument();
    expect(screen.getByText("2026-07-04")).toBeInTheDocument();
    expect(screen.getByText("A test article description.")).toBeInTheDocument();
    unmount();

    renderArticles([]);
    expect(await screen.findByText("No Articles Yet")).toBeInTheDocument();
  });

  it("builds article index metadata", () => {
    expect(articlesMeta()[0]).toMatchObject({ title: "Articles | PokeDojo" });
  });

  it("loads an article detail with parsed markdown and a 404 for missing files", async () => {
    const result = await articleLoader(
      routeArgs(new Request("https://pokedojo.pro/articles/deck-building-basics"), {
        slug: "deck-building-basics",
      }),
    );

    expect(result.data.article).toMatchObject({
      category: "Game Fundamentals",
      publishedAt: "2026-05-19",
      slug: "deck-building-basics",
      title: "Deck Building Basics",
    });
    expect(result.data.article.content).toContain("60-card Pokémon TCG deck");
    expect(result.data.decklistCards).toEqual({});
    expect(result.data.decklistError).toBeNull();
    expect(cardSearchState.calls.at(-1)).toEqual([]);

    await expect(
      articleLoader(routeArgs(new Request("https://pokedojo.pro/articles/missing"), { slug: "missing" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      articleLoader(routeArgs(new Request("https://pokedojo.pro/articles"))),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("resolves referenced cards when an article contains card tags", async () => {
    const result = await articleLoader(
      routeArgs(new Request("https://pokedojo.pro/articles/n-s-zoroark-ex-deck-guide"), {
        slug: "n-s-zoroark-ex-deck-guide",
      }),
    );

    expect(result.data.article.title).toBe("N's Zoroark ex Deck Guide");
    expect(cardSearchState.calls.at(-1)?.length).toBeGreaterThan(0);
    expect(result.data.decklistCards).toEqual({});
  });

  it("renders article detail content and metadata fallbacks", async () => {
    renderArticle();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Sample Article" }),
    ).toBeInTheDocument();
    expect(screen.getByText("A test article description.")).toBeInTheDocument();
    expect(screen.getByText("Strategy")).toBeInTheDocument();
    const backLinks = screen.getAllByRole("link", { name: /Back to Articles/i });
    expect(backLinks.length).toBeGreaterThan(0);
    for (const link of backLinks) {
      expect(link).toHaveAttribute("href", "/articles");
    }
    expect(screen.getByText("Plain article body.")).toBeInTheDocument();

    expect(articleMeta({ loaderData: undefined })[0]).toMatchObject({
      title: "Article Not Found | PokeDojo",
    });
    expect(
      articleMeta({
        loaderData: {
          article: {
            description: "A test article description.",
            slug: "sample-article",
            title: "Sample Article",
          },
        },
      })[0],
    ).toMatchObject({ title: "Sample Article | PokeDojo" });
  });
});
