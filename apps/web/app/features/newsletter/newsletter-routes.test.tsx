import { render, screen } from "@testing-library/react";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type EditionStatus = "approved" | "draft" | "sending" | "sent";

interface FakeEdition {
  generatedAt: string;
  id: string;
  intro: string;
  publishedAt?: string;
  sections: readonly {
    category: string;
    emoji: string;
    stories: readonly {
      blurb: string;
      headline: string;
      sources: readonly { label: string; title?: string; url: string }[];
    }[];
  }[];
  sentAt?: string;
  status: EditionStatus;
}

const fakeState = vi.hoisted(() => {
  const editions: FakeEdition[] = [];
  return {
    editions,
    getDecodeError: false,
  };
});

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Effect, Layer } = await import("effect");

  const queries = {
    getEdition: (id: string) => {
      if (fakeState.getDecodeError) {
        return Effect.fail(
          new actual.FirestoreDecodeError({
            collection: "newsletter_editions",
            docId: id,
            issue: "publishedAt: Expected ISO string",
            operation: "getEdition",
          }),
        );
      }
      const found = fakeState.editions.find((edition) => edition.id === id);
      return found === undefined
        ? Effect.fail(new actual.EditionNotFoundError(id))
        : Effect.succeed(found);
    },
    listEditions: () => Effect.succeed(fakeState.editions),
    publishEdition: () => Effect.void,
    setPublishedAt: () => Effect.void,
    transitionEditionStatus: () => Effect.void,
    updateEditionStatus: () => Effect.void,
  };

  return {
    ...actual,
    NewsletterQueriesLive: Layer.succeed(actual.NewsletterQueries, queries),
  };
});

const { default: NewsletterIndex, loader: indexLoader } = await import("~/routes/newsletter._index");
const { default: NewsletterDetail, loader: detailLoader } = await import(
  "~/routes/newsletter.$editionId"
);
const { loader: sitemapLoader } = await import("~/routes/sitemap[.]xml");

function makeEdition(overrides: Partial<FakeEdition> = {}): FakeEdition {
  return {
    generatedAt: "2026-12-19T05:00:00.000Z",
    id: "2026-12-19",
    intro: "Week in review.",
    sections: [
      {
        category: "meta",
        emoji: "📈",
        stories: [
          {
            blurb: "Meta blurb.",
            headline: "Meta headline",
            sources: [{ label: "Limitless", title: "Meta", url: "https://example.com/meta" }],
          },
        ],
      },
    ],
    status: "draft",
    ...overrides,
  };
}

function routeArgs(request: Request, params: Record<string, string> = {}) {
  return {
    context: new RouterContextProvider(),
    params,
    pattern: "/newsletter",
    request,
    url: new URL(request.url),
  };
}

beforeEach(() => {
  fakeState.editions = [];
  fakeState.getDecodeError = false;
  vi.stubEnv("POKEDOJO_ENV", "prod");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("newsletter public visibility", () => {
  it("lists only editions with publishedAt in production regardless of email status", async () => {
    fakeState.editions = [
      makeEdition({ id: "2026-12-19", publishedAt: "2026-12-20T05:00:00.000Z", status: "sent" }),
      makeEdition({ id: "2026-12-12", status: "draft" }),
      makeEdition({ id: "2026-12-05", status: "approved" }),
      makeEdition({ id: "2026-11-28", status: "sending" }),
      makeEdition({ id: "2026-11-21", status: "sent" }),
    ];

    const result = await indexLoader(
      routeArgs(new Request("https://pokedojo.pro/newsletter")),
    );

    expect(result.data.editions.map((edition) => edition.id)).toEqual(["2026-12-19"]);
  });

  it("shows unpublished editions in development preview", async () => {
    vi.stubEnv("POKEDOJO_ENV", "dev");
    fakeState.editions = [
      makeEdition({ id: "2026-12-19", status: "draft" }),
      makeEdition({ id: "2026-12-12", status: "approved" }),
      makeEdition({ id: "2026-12-05", publishedAt: "2026-12-06T05:00:00.000Z", status: "sent" }),
    ];

    const result = await indexLoader(
      routeArgs(new Request("https://dev.pokedojo.pro/newsletter")),
    );

    expect(result.data.editions.map((edition) => edition.id)).toEqual([
      "2026-12-19",
      "2026-12-12",
      "2026-12-05",
    ]);
  });

  it("returns 404 for an unpublished edition in production", async () => {
    for (const status of ["draft", "approved", "sending", "sent"] as const) {
      fakeState.editions = [makeEdition({ id: "2026-12-19", status })];
      await expect(
        detailLoader(
          routeArgs(new Request("https://pokedojo.pro/newsletter/2026-12-19"), {
            editionId: "2026-12-19",
          }),
        ),
      ).rejects.toMatchObject({ status: 404 });
    }
  });

  it("returns a published edition in production", async () => {
    fakeState.editions = [
      makeEdition({
        publishedAt: "2026-12-20T05:00:00.000Z",
        status: "approved",
      }),
    ];

    const result = await detailLoader(
      routeArgs(new Request("https://pokedojo.pro/newsletter/2026-12-19"), {
        editionId: "2026-12-19",
      }),
    );

    expect(result.data.edition.id).toBe("2026-12-19");
  });

  it("returns a preview edition in development", async () => {
    vi.stubEnv("POKEDOJO_ENV", "dev");
    fakeState.editions = [makeEdition({ status: "approved" })];

    const result = await detailLoader(
      routeArgs(new Request("https://dev.pokedojo.pro/newsletter/2026-12-19"), {
        editionId: "2026-12-19",
      }),
    );

    expect(result.data.edition.id).toBe("2026-12-19");
  });

  it("maps malformed edition decode errors to 404", async () => {
    fakeState.getDecodeError = true;

    await expect(
      detailLoader(
        routeArgs(new Request("https://pokedojo.pro/newsletter/2026-12-19"), {
          editionId: "2026-12-19",
        }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("includes only published editions in the sitemap", async () => {
    fakeState.editions = [
      makeEdition({ id: "2026-12-19", publishedAt: "2026-12-20T05:00:00.000Z", status: "sent" }),
      makeEdition({ id: "2026-12-12", status: "draft" }),
      makeEdition({ id: "2026-12-05", status: "approved" }),
      makeEdition({ id: "2026-11-28", status: "sending" }),
      makeEdition({ id: "2026-11-21", status: "sent" }),
    ];

    const response = await sitemapLoader(
      routeArgs(new Request("https://pokedojo.pro/sitemap.xml")),
    );
    const xml = await response.text();

    expect(xml).toContain("https://pokedojo.pro/newsletter/2026-12-19");
    expect(xml).not.toContain("https://pokedojo.pro/newsletter/2026-12-12");
    expect(xml).not.toContain("https://pokedojo.pro/newsletter/2026-12-05");
    expect(xml).not.toContain("https://pokedojo.pro/newsletter/2026-11-28");
    expect(xml).not.toContain("https://pokedojo.pro/newsletter/2026-11-21");
  });
});

describe("newsletter unpublished preview indicators", () => {
  it("renders Draft and Unpublished indicators on the archive in development", async () => {
    const Stub = createRoutesStub([
      {
        Component: NewsletterIndex,
        loader: () => ({
          editions: [
            makeEdition({ id: "2026-12-19", status: "draft" }),
            makeEdition({ id: "2026-12-12", status: "approved" }),
          ],
        }),
        path: "/newsletter",
      },
    ]);

    render(<Stub initialEntries={["/newsletter"]} />);

    expect(await screen.findByText("Draft")).toBeInTheDocument();
    expect(screen.getByText("Unpublished")).toBeInTheDocument();
  });

  it("renders an Unpublished indicator on an approved issue detail in development", async () => {
    const Stub = createRoutesStub([
      {
        Component: NewsletterDetail,
        loader: () => ({ edition: makeEdition({ status: "approved" }) }),
        path: "/newsletter/:editionId",
      },
    ]);

    render(<Stub initialEntries={["/newsletter/2026-12-19"]} />);

    expect(await screen.findByText("Unpublished")).toBeInTheDocument();
  });
});
