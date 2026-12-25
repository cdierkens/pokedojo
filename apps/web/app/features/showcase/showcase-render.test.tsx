import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth/identity.server", () => ({ getVerifiedEmail: vi.fn() }));
vi.mock("~/lib/firebase.client", () => ({ auth: {}, ensureUser: vi.fn(), resetAuthBootstrap: vi.fn() }));

import ShowcaseRoute from "~/routes/showcase";

describe("/showcase render", () => {
  it("renders the engine tour sections", async () => {
    const Stub = createRoutesStub([
      {
        Component: ShowcaseRoute,
        loader: () => ({ now: new Date().toISOString(), status: [] }),
        path: "/showcase",
      },
    ]);
    render(<Stub initialEntries={["/showcase"]} />);

    expect(await screen.findByRole("heading", { level: 1, name: "PokeDojo — the engine" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "18 ingest sources → BigQuery → LLM transformers → Firestore" }),
    ).toBeInTheDocument();
    expect(screen.getByText("TCGdex")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Copy-paste commands" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Copy" }).length).toBeGreaterThan(0);
  });

  it("surfaces zero-output and quiet output signals with last-output age", async () => {
    const now = new Date("2026-12-22T12:00:00.000Z");
    const lastOutputAt = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString();
    const base = { activeRun: null, lastRun: null };
    const Stub = createRoutesStub([
      {
        Component: ShowcaseRoute,
        loader: () => ({
          now: now.toISOString(),
          status: [
            {
              ...base,
              health: "healthy",
              output: { consecutiveZeroRuns: 3, lastOutputAt: null, state: "zero-output" },
              source: "reddit-posts",
            },
            {
              ...base,
              health: "healthy",
              output: { consecutiveZeroRuns: 5, lastOutputAt, state: "quiet" },
              source: "tcgdex",
            },
          ],
        }),
        path: "/showcase",
      },
    ]);
    render(<Stub initialEntries={["/showcase"]} />);

    expect(await screen.findByText(/zero output · none recent/)).toBeInTheDocument();
    expect(screen.getAllByText(/quiet · 5d ago/).length).toBeGreaterThan(0);
  });
});
