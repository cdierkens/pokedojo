import { render, screen, within } from "@testing-library/react";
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

const {
  action: newsletterIndexAction,
  default: NewsletterIndex,
  loader: indexLoader,
} = await import("~/routes/newsletter._index");
const {
  action: newsletterDetailAction,
  default: NewsletterDetail,
  loader: detailLoader,
} = await import("~/routes/newsletter.$editionId");
const { newsletterSignupAction } = await import(
  "~/features/newsletter/newsletter-signup-action.server"
);
const { loader: sitemapLoader } = await import("~/routes/sitemap[.]xml");

function makeEdition(overrides: Partial<FakeEdition> = {}): FakeEdition {
  return {
    generatedAt: "2026-12-19T05:00:00.000Z",
    id: "2026-12-19",
    intro: "Week in review.",
    publishedAt: "2026-12-19T06:00:00.000Z",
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
    status: "sent",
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
      makeEdition({ id: "2026-12-17", publishedAt: undefined, status: "draft" }),
      makeEdition({ id: "2026-12-15", publishedAt: undefined, status: "approved" }),
      makeEdition({ id: "2026-12-13", publishedAt: undefined, status: "sending" }),
      makeEdition({ id: "2026-12-11", publishedAt: undefined, status: "sent" }),
    ];

    const result = await indexLoader(
      routeArgs(new Request("https://pokedojo.pro/newsletter")),
    );

    expect(result.data.editions.map((edition) => edition.id)).toEqual(["2026-12-19"]);
    expect(result.data.isPreview).toBe(false);
  });

  it("shows unpublished editions in development preview", async () => {
    vi.stubEnv("POKEDOJO_ENV", "dev");
    fakeState.editions = [
      makeEdition({ id: "2026-12-19", publishedAt: undefined, status: "draft" }),
      makeEdition({ id: "2026-12-12", publishedAt: undefined, status: "approved" }),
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
    expect(result.data.isPreview).toBe(true);
  });

  it("returns 404 for an unpublished edition in production", async () => {
    for (const status of ["draft", "approved", "sending", "sent"] as const) {
      fakeState.editions = [makeEdition({ id: "2026-12-19", publishedAt: undefined, status })];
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
    fakeState.editions = [makeEdition({ id: "2026-12-19", status: "approved" })];

    const result = await detailLoader(
      routeArgs(new Request("https://pokedojo.pro/newsletter/2026-12-19"), {
        editionId: "2026-12-19",
      }),
    );

    expect(result.data.edition.id).toBe("2026-12-19");
    expect(result.data.isPreview).toBe(false);
    expect(result.data.nextEdition).toBeNull();
    expect(result.data.previousEdition).toBeNull();
  });

  it("returns a preview edition in development", async () => {
    vi.stubEnv("POKEDOJO_ENV", "dev");
    fakeState.editions = [makeEdition({ publishedAt: undefined, status: "approved" })];

    const result = await detailLoader(
      routeArgs(new Request("https://dev.pokedojo.pro/newsletter/2026-12-19"), {
        editionId: "2026-12-19",
      }),
    );

    expect(result.data.edition.id).toBe("2026-12-19");
    expect(result.data.isPreview).toBe(true);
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
      makeEdition({ id: "2026-12-12", publishedAt: undefined, status: "draft" }),
      makeEdition({ id: "2026-12-05", publishedAt: undefined, status: "approved" }),
      makeEdition({ id: "2026-11-28", publishedAt: undefined, status: "sending" }),
      makeEdition({ id: "2026-11-21", publishedAt: undefined, status: "sent" }),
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

describe("chronological archive", () => {
  it("features the latest edition and groups remaining editions by month using edition date", async () => {
    const editions = [
      makeEdition({ generatedAt: "2027-01-01T00:00:00.000Z", id: "2026-12-05" }),
      makeEdition({ generatedAt: "2020-01-01T00:00:00.000Z", id: "2026-12-19" }),
      makeEdition({ generatedAt: "2028-01-01T00:00:00.000Z", id: "2026-11-28" }),
      makeEdition({ generatedAt: "2021-01-01T00:00:00.000Z", id: "2026-12-12" }),
      makeEdition({ generatedAt: "2029-01-01T00:00:00.000Z", id: "2026-10-01" }),
    ];
    const Stub = createRoutesStub([
      {
        Component: NewsletterIndex,
        loader: () => ({ editions, isPreview: false }),
        path: "/newsletter",
      },
    ]);

    render(<Stub initialEntries={["/newsletter"]} />);

    const featured = await screen.findByRole("region", { name: /Latest issue/i });
    const featuredLink = within(featured).getByRole("link", { name: /December 19, 2026/i });
    expect(featuredLink).toHaveAttribute("href", "/newsletter/2026-12-19");

    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual([
      "Get the Dojo Dispatch",
      "Latest issue",
      "December 2026",
      "November 2026",
      "October 2026",
    ]);

    const december = screen.getByRole("region", { name: "December 2026" });
    expect(within(december).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/newsletter/2026-12-12",
      "/newsletter/2026-12-05",
    ]);

    const november = screen.getByRole("region", { name: "November 2026" });
    expect(within(november).getByRole("link")).toHaveAttribute("href", "/newsletter/2026-11-28");
  });

  it("renders an explicit empty state when no editions exist", async () => {
    const Stub = createRoutesStub([
      {
        Component: NewsletterIndex,
        loader: () => ({ editions: [], isPreview: false }),
        path: "/newsletter",
      },
    ]);

    render(<Stub initialEntries={["/newsletter"]} />);

    expect(await screen.findByText("No issues published yet")).toBeInTheDocument();
    expect(screen.getByText(/New Dojo Dispatch issues will appear here when published/i)).toBeInTheDocument();
  });

  it("does not render internal status badges for published editions", async () => {
    const Stub = createRoutesStub([
      {
        Component: NewsletterIndex,
        loader: () => ({
          editions: [
            makeEdition({ id: "2026-12-19", status: "sent" }),
            makeEdition({ id: "2026-12-12", status: "sending" }),
            makeEdition({ id: "2026-12-05", status: "approved" }),
          ],
          isPreview: false,
        }),
        path: "/newsletter",
      },
    ]);

    render(<Stub initialEntries={["/newsletter"]} />);
    await screen.findByRole("region", { name: /Latest issue/i });

    for (const status of ["Sent", "Sending", "Approved", "Draft", "Unpublished"]) {
      expect(screen.queryByText(status)).not.toBeInTheDocument();
    }
  });
});

describe("issue navigation", () => {
  it("orders previous and next published editions by edition date despite generatedAt", async () => {
    fakeState.editions = [
      makeEdition({ generatedAt: "2020-01-01T00:00:00.000Z", id: "2026-12-19" }),
      makeEdition({ generatedAt: "2029-01-01T00:00:00.000Z", id: "2026-12-12" }),
      makeEdition({ generatedAt: "2021-01-01T00:00:00.000Z", id: "2026-11-28" }),
      makeEdition({ id: "2026-12-15", publishedAt: undefined, status: "draft" }),
    ];

    const result = await detailLoader(
      routeArgs(new Request("https://pokedojo.pro/newsletter/2026-12-12"), {
        editionId: "2026-12-12",
      }),
    );

    expect(result.data.nextEdition?.id).toBe("2026-12-19");
    expect(result.data.previousEdition?.id).toBe("2026-11-28");
  });

  it("renders previous and next links only when neighboring published editions exist", async () => {
    const Stub = createRoutesStub([
      {
        Component: NewsletterDetail,
        loader: () => ({
          edition: makeEdition({ id: "2026-12-12" }),
          isPreview: false,
          nextEdition: makeEdition({ id: "2026-12-19" }),
          previousEdition: makeEdition({ id: "2026-11-28" }),
        }),
        path: "/newsletter/:editionId",
      },
    ]);

    render(<Stub initialEntries={["/newsletter/2026-12-12"]} />);

    const nav = await screen.findByRole("navigation", { name: /Issue navigation/i });
    expect(within(nav).getByRole("link", { name: /Previous issue/i })).toHaveAttribute(
      "href",
      "/newsletter/2026-11-28",
    );
    expect(within(nav).getByRole("link", { name: /Next issue/i })).toHaveAttribute(
      "href",
      "/newsletter/2026-12-19",
    );
  });

  it("omits neighbor links and navigation when there are no neighbors", async () => {
    const Stub = createRoutesStub([
      {
        Component: NewsletterDetail,
        loader: () => ({
          edition: makeEdition({ id: "2026-12-19" }),
          isPreview: false,
          nextEdition: null,
          previousEdition: null,
        }),
        path: "/newsletter/:editionId",
      },
    ]);

    render(<Stub initialEntries={["/newsletter/2026-12-19"]} />);
    await screen.findByRole("heading", { level: 1 });

    expect(screen.queryByRole("navigation", { name: /Issue navigation/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Previous issue/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Next issue/i })).not.toBeInTheDocument();
  });

  it("hides internal status badges on issue pages even for sent or sending editions", async () => {
    const Stub = createRoutesStub([
      {
        Component: NewsletterDetail,
        loader: () => ({
          edition: makeEdition({ id: "2026-12-19", status: "sending" }),
          isPreview: false,
          nextEdition: null,
          previousEdition: null,
        }),
        path: "/newsletter/:editionId",
      },
    ]);

    render(<Stub initialEntries={["/newsletter/2026-12-19"]} />);
    await screen.findByRole("heading", { level: 1 });

    for (const status of ["Sent", "Sending", "Approved", "Draft", "Unpublished"]) {
      expect(screen.queryByText(status)).not.toBeInTheDocument();
    }
  });
});

function expectFollows(earlier: HTMLElement, later: HTMLElement) {
  expect(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
}

describe("newsletter signup placement", () => {
  it("wires the shared signup action on newsletter routes", () => {
    expect(newsletterIndexAction).toBe(newsletterSignupAction);
    expect(newsletterDetailAction).toBe(newsletterSignupAction);
  });

  it("renders the signup form between the archive header and editions", async () => {
    const Stub = createRoutesStub([
      {
        Component: NewsletterIndex,
        loader: () => ({ editions: [makeEdition()], isPreview: false }),
        path: "/newsletter",
      },
    ]);

    render(<Stub initialEntries={["/newsletter"]} />);

    const heading = await screen.findByRole("heading", { level: 1, name: "Newsletter" });
    const signup = screen.getByRole("region", { name: /Get the Dojo Dispatch/i });
    const latest = screen.getByRole("region", { name: /Latest issue/i });
    expect(within(signup).getByLabelText(/email address/i)).toHaveAttribute("type", "email");
    expect(within(signup).getByRole("button", { name: /subscribe/i })).toBeInTheDocument();
    expectFollows(heading, signup);
    expectFollows(signup, latest);
  });

  it("renders the signup form after issue content and before issue navigation", async () => {
    const Stub = createRoutesStub([
      {
        Component: NewsletterDetail,
        loader: () => ({
          edition: makeEdition(),
          isPreview: false,
          nextEdition: makeEdition({ id: "2026-12-26" }),
          previousEdition: makeEdition({ id: "2026-12-12" }),
        }),
        path: "/newsletter/:editionId",
      },
    ]);

    render(<Stub initialEntries={["/newsletter/2026-12-19"]} />);
    await screen.findByRole("heading", { level: 1 });

    const content = screen.getByText("Meta blurb.");
    const signup = screen.getByRole("region", { name: /Get the Dojo Dispatch/i });
    const navigation = screen.getByRole("navigation", { name: /Issue navigation/i });
    expect(within(signup).getByLabelText(/email address/i)).toHaveAttribute("type", "email");
    expect(within(signup).getByRole("button", { name: /subscribe/i })).toBeInTheDocument();
    expectFollows(content, signup);
    expectFollows(signup, navigation);
  });
});

describe("newsletter unpublished preview indicators", () => {
  it("renders Draft and Unpublished indicators on the archive in development", async () => {
    const Stub = createRoutesStub([
      {
        Component: NewsletterIndex,
        loader: () => ({
          editions: [
            makeEdition({ id: "2026-12-19", publishedAt: undefined, status: "draft" }),
            makeEdition({ id: "2026-12-12", publishedAt: undefined, status: "approved" }),
          ],
          isPreview: true,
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
        loader: () => ({
          edition: makeEdition({ publishedAt: undefined, status: "approved" }),
          isPreview: true,
          nextEdition: null,
          previousEdition: null,
        }),
        path: "/newsletter/:editionId",
      },
    ]);

    render(<Stub initialEntries={["/newsletter/2026-12-19"]} />);

    expect(await screen.findByText("Unpublished")).toBeInTheDocument();
  });
});
