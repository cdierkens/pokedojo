import type { GlossaryDoc } from "@pokedojo/types";

import { render, screen } from "@testing-library/react";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const glossaryState = vi.hoisted(() => {
  const docs: GlossaryDoc[] = [];
  return { docs };
});

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Effect, Layer } = await import("effect");
  return {
    ...actual,
    GlossaryQueriesLive: Layer.succeed(
      actual.GlossaryQueries,
      actual.GlossaryQueries.of({
        batchUpsert: () => Effect.succeed(0),
        getById: () => Effect.die("unused"),
        list: () => Effect.succeed(glossaryState.docs),
        search: () => Effect.succeed([]),
        upsert: () => Effect.void,
      }),
    ),
  };
});

const {
  default: AcademyIndex,
  loader: academyIndexLoader,
  meta: academyIndexMeta,
} = await import("~/routes/academy._index");
const {
  default: GuideIndex,
  loader: guideIndexLoader,
  meta: guideIndexMeta,
} = await import("~/routes/academy.$guide._index");
const {
  default: ChapterDetail,
  loader: chapterLoader,
  meta: chapterMeta,
} = await import("~/routes/academy.$guide.$chapter");
const { default: Glossary, loader: glossaryLoader } = await import("~/routes/academy.glossary");

function routeArgs(request: Request, params: Record<string, string> = {}) {
  return {
    context: new RouterContextProvider(),
    params,
    pattern: "/academy",
    request,
    url: new URL(request.url),
  };
}

const makeDoc = (overrides: Partial<GlossaryDoc> = {}): GlossaryDoc => ({
  aliases: [],
  categories: ["slang"],
  confidence: "verified",
  contentMode: "plain",
  createdAt: "2026-01-01T00:00:00.000Z",
  definition: "A definition.",
  discipline: "Strategy",
  frequency: 1,
  id: "concept",
  lastRefinedAt: "2026-01-01T00:00:00.000Z",
  name: "Concept",
  related: [],
  sourceRefs: [],
  usageContexts: [],
  weight: 1,
  ...overrides,
});

beforeEach(() => {
  glossaryState.docs = [];
  vi.stubEnv("POKEDOJO_ENV", "production");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("academy routes", () => {
  it("loads and renders the three academy guides and glossary link", async () => {
    const result = await academyIndexLoader(
      routeArgs(new Request("https://pokedojo.pro/academy")),
    );
    expect(result.data.guides.map((guide) => guide.slug)).toEqual(["build", "learn", "play"]);
    expect(academyIndexMeta()[0]).toMatchObject({ title: "Academy | PokeDojo" });

    const Stub = createRoutesStub([
      {
        Component: AcademyIndex,
        HydrateFallback: () => null,
        loader: () => ({ guides: result.data.guides }),
        path: "/academy",
      },
    ]);
    render(<Stub initialEntries={["/academy"]} />);

    expect(
      await screen.findByRole("heading", { level: 1, name: /The Academy\./i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Build/i })).toHaveAttribute("href", "/academy/build");
    expect(screen.getByRole("link", { name: /Learn/i })).toHaveAttribute("href", "/academy/learn");
    expect(screen.getByRole("link", { name: /Play/i })).toHaveAttribute("href", "/academy/play");
    expect(screen.getByRole("link", { name: /Glossary/i })).toHaveAttribute(
      "href",
      "/academy/glossary",
    );
  });

  it("loads guide chapters in order and returns 404 for unknown guides", async () => {
    const result = await guideIndexLoader(
      routeArgs(new Request("https://pokedojo.pro/academy/build"), { guide: "build" }),
    );

    expect(result.data.guideSlug).toBe("build");
    expect(result.data.guide.title).toBe("Build");
    expect(result.data.chapters.length).toBeGreaterThan(0);
    expect(result.data.chapters[0]).toMatchObject({
      chapter: 1,
      slug: "what-makes-a-deck-work",
      title: "What Makes a Deck Work",
    });
    for (let i = 1; i < result.data.chapters.length; i += 1) {
      expect(result.data.chapters[i - 1]?.chapter).toBeLessThan(
        result.data.chapters[i]?.chapter ?? 0,
      );
    }

    await expect(
      guideIndexLoader(
        routeArgs(new Request("https://pokedojo.pro/academy/nope"), { guide: "nope" }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      guideIndexLoader(routeArgs(new Request("https://pokedojo.pro/academy"))),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("renders guide chapters and the empty guide state", async () => {
    const Stub = createRoutesStub([
      {
        Component: GuideIndex,
        HydrateFallback: () => null,
        loader: () => ({
          chapters: [
            {
              chapter: 1,
              description: "Start here.",
              slug: "first-chapter",
              title: "First Chapter",
            },
          ],
          guide: { description: "Build a deck.", title: "Build" },
          guideSlug: "build",
        }),
        path: "/academy/:guide",
      },
    ]);
    const { unmount } = render(<Stub initialEntries={["/academy/build"]} />);

    expect(await screen.findByRole("heading", { level: 1, name: "Build" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /First Chapter/i })).toHaveAttribute(
      "href",
      "/academy/build/first-chapter",
    );
    unmount();

    const EmptyStub = createRoutesStub([
      {
        Component: GuideIndex,
        HydrateFallback: () => null,
        loader: () => ({
          chapters: [],
          guide: { description: "Build a deck.", title: "Build" },
          guideSlug: "build",
        }),
        path: "/academy/:guide",
      },
    ]);
    render(<EmptyStub initialEntries={["/academy/build"]} />);
    expect(await screen.findByText("Coming Soon")).toBeInTheDocument();

    expect(guideIndexMeta({ loaderData: undefined })[0]).toMatchObject({
      title: "Guide Not Found | PokeDojo",
    });
    expect(guideIndexMeta({ loaderData: { guide: { title: "Build" } } })[0]).toMatchObject({
      title: "Build Guide | PokeDojo",
    });
  });

  it("loads a chapter with prev/next navigation and 404s missing files", async () => {
    const result = await chapterLoader(
      routeArgs(new Request("https://pokedojo.pro/academy/build/what-makes-a-deck-work"), {
        chapter: "what-makes-a-deck-work",
        guide: "build",
      }),
    );

    expect(result.data).toMatchObject({
      chapter: 1,
      guide: "build",
      guideTitle: "Build",
      next: { slug: "your-attack-plan", title: "Your Attack Plan" },
      prev: null,
      slug: "what-makes-a-deck-work",
      title: "What Makes a Deck Work",
    });
    expect(result.data.content).toContain("Every card you include means a card you exclude.");

    await expect(
      chapterLoader(
        routeArgs(new Request("https://pokedojo.pro/academy/build/missing"), {
          chapter: "missing",
          guide: "build",
        }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      chapterLoader(routeArgs(new Request("https://pokedojo.pro/academy/build"))),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("renders chapter content, navigation, and metadata", async () => {
    const Stub = createRoutesStub([
      {
        Component: ChapterDetail,
        HydrateFallback: () => null,
        loader: () => ({
          chapter: 2,
          content: "Chapter **body** content.",
          description: "Chapter description.",
          guide: "build",
          guideTitle: "Build",
          next: { slug: "third", title: "Third Chapter" },
          prev: { slug: "first", title: "First Chapter" },
          slug: "second",
          title: "Second Chapter",
        }),
        path: "/academy/:guide/:chapter",
      },
    ]);
    render(<Stub initialEntries={["/academy/build/second"]} />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Second Chapter" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Chapter 2")).toBeInTheDocument();
    expect(screen.getByText("Chapter description.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "First Chapter" })).toHaveAttribute(
      "href",
      "/academy/build/first",
    );
    expect(screen.getByRole("link", { name: "Third Chapter" })).toHaveAttribute(
      "href",
      "/academy/build/third",
    );
    expect(chapterMeta({ loaderData: undefined })[0]).toMatchObject({
      title: "Chapter Not Found | PokeDojo",
    });
    expect(
      chapterMeta({
        loaderData: {
          chapter: 2,
          content: "",
          description: "Chapter description.",
          guide: "build",
          guideTitle: "Build",
          next: null,
          prev: null,
          slug: "second",
          title: "Second Chapter",
        },
      })[0],
    ).toMatchObject({ title: "Second Chapter — Build Guide | PokeDojo" });
  });

  it("loads glossary concepts from Firestore docs and filters by query", async () => {
    glossaryState.docs = [
      makeDoc({
        aliases: ["Prize Map"],
        definition: "Planning which prizes to take.",
        discipline: "Strategy",
        frequency: 3,
        id: "prize_mapping",
        name: "Prize Mapping",
        related: ["sequencing"],
        weight: 2,
      }),
      makeDoc({
        categories: ["card-verb"],
        definition: "Moving your Active Pokémon.",
        discipline: "Advanced Logic",
        id: "pivot",
        name: "Pivot",
        weight: 1,
      }),
    ];

    const all = await glossaryLoader(
      routeArgs(new Request("https://pokedojo.pro/academy/glossary")),
    );
    expect(all.data.query).toBe("");
    expect(all.data.concepts.map((concept) => concept.name)).toEqual(["Prize Mapping", "Pivot"]);

    const filtered = await glossaryLoader(
      routeArgs(new Request("https://pokedojo.pro/academy/glossary?q=prize")),
    );
    expect(filtered.data.query).toBe("prize");
    expect(filtered.data.concepts.map((concept) => concept.name)).toEqual(["Prize Mapping"]);

    const empty = await glossaryLoader(
      routeArgs(new Request("https://pokedojo.pro/academy/glossary?q=missing")),
    );
    expect(empty.data.concepts).toEqual([]);
  });

  it("renders glossary concepts, aliases, frequency, related links, and empty state", async () => {
    const Stub = createRoutesStub([
      {
        Component: Glossary,
        HydrateFallback: () => null,
        loader: () => ({
          concepts: [
            {
              aliases: ["Prize Map"],
              category: "Strategy",
              definition: "Planning which prizes to take.",
              frequency: 3,
              id: "prize_mapping",
              name: "Prize Mapping",
              related: ["sequencing"],
              weight: 2,
            },
          ],
          query: "",
        }),
        path: "/academy/glossary",
      },
    ]);
    const { unmount } = render(<Stub initialEntries={["/academy/glossary"]} />);

    expect(await screen.findByRole("heading", { level: 2, name: "Prize Mapping" })).toBeInTheDocument();
    expect(screen.getByText("Prize Map")).toBeInTheDocument();
    expect(screen.getByText("3 mentions")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Sequencing/i })).toHaveAttribute(
      "href",
      "/academy/glossary#sequencing",
    );
    unmount();

    const EmptyStub = createRoutesStub([
      {
        Component: Glossary,
        HydrateFallback: () => null,
        loader: () => ({ concepts: [], query: "missing" }),
        path: "/academy/glossary",
      },
    ]);
    render(<EmptyStub initialEntries={["/academy/glossary"]} />);
    expect(await screen.findByText("No concepts found")).toBeInTheDocument();
    expect(screen.getByText(/missing/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Clear Search/i })).toBeInTheDocument();
  });
});
