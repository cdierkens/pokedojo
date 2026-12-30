import type { ReleaseNoteDoc } from "@pokedojo/db";

import { render, screen } from "@testing-library/react";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakeState = vi.hoisted(() => {
  const notes: ReleaseNoteDoc[] = [];
  return { notes };
});

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Effect, Layer } = await import("effect");

  const queries = {
    getNote: (tag: string) => Effect.fail(new actual.ReleaseNoteNotFoundError(tag)),
    listNotes: () => Effect.succeed(fakeState.notes),
    publishNote: () => Effect.void,
    saveDraft: () => Effect.void,
  };

  return {
    ...actual,
    ReleaseNotesQueriesLive: Layer.succeed(actual.ReleaseNotesQueries, queries),
  };
});

const { default: ReleaseNotesRoute, loader, meta } = await import("~/routes/release-notes");

function makeNote(overrides: Partial<ReleaseNoteDoc> = {}): ReleaseNoteDoc {
  return {
    generatedAt: "2026-12-29T12:00:00.000Z",
    id: "v0.19.3",
    notes: ["Added release notes page", "Updated footer link"],
    publishedAt: "2026-12-29T13:00:00.000Z",
    range: { from: "v0.19.2", to: "v0.19.3" },
    status: "published",
    ...overrides,
  };
}

function routeArgs(request: Request) {
  return {
    context: new RouterContextProvider(),
    params: {},
    pattern: "/release-notes",
    request,
    url: new URL(request.url),
  };
}

beforeEach(() => {
  fakeState.notes = [];
  vi.stubEnv("POKEDOJO_ENV", "prod");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("release notes loader", () => {
  it("returns only published notes with public cache headers in production", async () => {
    const published = makeNote({ id: "v0.19.3", status: "published" });
    const draft = makeNote({ id: "v0.20.0", publishedAt: undefined, status: "draft" });
    fakeState.notes = [draft, published];

    const result = await loader(routeArgs(new Request("https://pokedojo.pro/release-notes")));

    expect(result.data.isPreview).toBe(false);
    expect(result.data.notes.map((note) => note.id)).toEqual(["v0.19.3"]);
    expect(result.init).toMatchObject({
      headers: { "Cache-Control": "public, max-age=60, s-maxage=300" },
    });
  });

  it("includes drafts in dev context", async () => {
    vi.stubEnv("POKEDOJO_ENV", "dev");
    const published = makeNote({
      generatedAt: "2026-12-20T12:00:00.000Z",
      id: "v0.19.3",
      publishedAt: "2026-12-20T13:00:00.000Z",
    });
    const draft = makeNote({
      generatedAt: "2026-12-29T12:00:00.000Z",
      id: "v0.20.0",
      publishedAt: undefined,
      status: "draft",
    });
    fakeState.notes = [published, draft];

    const result = await loader(routeArgs(new Request("https://dev.pokedojo.pro/release-notes")));

    expect(result.data.isPreview).toBe(true);
    expect(result.data.notes.map((note) => note.id)).toEqual(["v0.20.0", "v0.19.3"]);
  });
});

describe("ReleaseNotesRoute", () => {
  it("renders the heading, tag, date, and notes list for published notes", async () => {
    const Stub = createRoutesStub([
      {
        Component: ReleaseNotesRoute,
        loader: () => ({ isPreview: false, notes: [makeNote()] }),
        path: "/release-notes",
      },
    ]);

    render(<Stub initialEntries={["/release-notes"]} />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Release notes" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "v0.19.3" })).toBeInTheDocument();
    expect(screen.getByText("December 29, 2026")).toBeInTheDocument();
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["Added release notes page", "Updated footer link"]);
    expect(screen.queryByText("Draft")).not.toBeInTheDocument();
  });

  it("renders a draft badge when previewing drafts", async () => {
    const Stub = createRoutesStub([
      {
        Component: ReleaseNotesRoute,
        loader: () => ({
          isPreview: true,
          notes: [
            makeNote({ id: "v0.20.0", publishedAt: undefined, status: "draft" }),
            makeNote({ id: "v0.19.3", status: "published" }),
          ],
        }),
        path: "/release-notes",
      },
    ]);

    render(<Stub initialEntries={["/release-notes"]} />);

    expect(await screen.findByRole("heading", { level: 2, name: "v0.20.0" })).toBeInTheDocument();
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.getAllByText("Draft")).toHaveLength(1);
  });

  it("renders an empty state when there are no visible notes", async () => {
    const Stub = createRoutesStub([
      {
        Component: ReleaseNotesRoute,
        loader: () => ({ isPreview: false, notes: [] }),
        path: "/release-notes",
      },
    ]);

    render(<Stub initialEntries={["/release-notes"]} />);

    expect(await screen.findByText("No release notes yet")).toBeInTheDocument();
    expect(screen.getByText("Published release notes will appear here.")).toBeInTheDocument();
  });
});

describe("release notes meta", () => {
  it("includes the title and canonical url", () => {
    expect(meta()).toContainEqual({ title: "Release notes | PokeDojo" });
    expect(meta()).toContainEqual({
      content: "https://pokedojo.pro/release-notes",
      property: "og:url",
    });
  });
});
