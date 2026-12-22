import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth/identity.server", () => ({ getVerifiedEmail: vi.fn() }));
vi.mock("~/lib/firebase.client", () => ({ auth: {}, ensureUser: vi.fn(), resetAuthBootstrap: vi.fn() }));

import ShowcaseRoute from "~/routes/showcase";

describe("/showcase render", () => {
  it("renders the engine tour sections", async () => {
    const Stub = createRoutesStub([
      { Component: ShowcaseRoute, loader: () => ({ status: [] }), path: "/showcase" },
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

  it("surfaces zero-output and quiet output signals", async () => {
    const base = { activeRun: null, lastRun: null };
    const Stub = createRoutesStub([
      {
        Component: ShowcaseRoute,
        loader: () => ({
          status: [
            {
              ...base,
              health: "healthy",
              output: { consecutiveZeroRuns: 3, lastOutputAt: null, state: "zero-output" },
              source: "twitter",
            },
            {
              ...base,
              health: "healthy",
              output: { consecutiveZeroRuns: 5, lastOutputAt: null, state: "quiet" },
              source: "tcgdex",
            },
          ],
        }),
        path: "/showcase",
      },
    ]);
    render(<Stub initialEntries={["/showcase"]} />);

    expect(await screen.findByText(/zero output · none recent/)).toBeInTheDocument();
    expect(screen.getAllByText(/quiet · none recent/).length).toBeGreaterThan(0);
  });
});
