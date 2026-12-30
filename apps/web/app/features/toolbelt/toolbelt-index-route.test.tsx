import { render, screen } from "@testing-library/react";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ToolbeltIndex, { loader } from "~/routes/toolbelt._index";

const load = (path = "/toolbelt") => {
  const url = new URL(path, "https://pokedojo.pro");
  const request = new Request(url);
  return loader({
    context: new RouterContextProvider(),
    params: {},
    pattern: "/toolbelt",
    request,
    url,
  });
};

function renderIndex(deckRadarEnabled: boolean) {
  const Stub = createRoutesStub([
    {
      Component: ToolbeltIndex,
      HydrateFallback: () => null,
      loader: () => ({ deckRadarEnabled }),
      path: "/toolbelt",
    },
  ]);
  render(<Stub initialEntries={["/toolbelt"]} />);
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("POKEDOJO_ENV", "production");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Toolbelt index", () => {
  it("enables deck-radar when POKEDOJO_ENV is dev", async () => {
    vi.stubEnv("POKEDOJO_ENV", "dev");
    const devUrl = new URL("https://dev.pokedojo.pro/toolbelt");
    const result = await loader({
      context: new RouterContextProvider(),
      params: {},
      pattern: "/toolbelt",
      request: new Request(devUrl),
      url: devUrl,
    });

    expect(result).toEqual({ deckRadarEnabled: true });
  });

  it("keeps deck-radar hidden on localhost and dev hosts in production", async () => {
    const localUrl = new URL("http://localhost/toolbelt");
    const local = await loader({
      context: new RouterContextProvider(),
      params: {},
      pattern: "/toolbelt",
      request: new Request(localUrl),
      url: localUrl,
    });
    expect(local).toEqual({ deckRadarEnabled: false });

    const devUrl = new URL("https://dev.pokedojo.pro/toolbelt");
    const dev = await loader({
      context: new RouterContextProvider(),
      params: {},
      pattern: "/toolbelt",
      request: new Request(devUrl),
      url: devUrl,
    });
    expect(dev).toEqual({ deckRadarEnabled: false });
  });

  it("hides deck-radar in production while the flag is off", async () => {
    expect(await load()).toEqual({ deckRadarEnabled: false });
  });

  it("renders the live tools and Deck Health Audit when deck-radar is on", async () => {
    renderIndex(true);

    expect(await screen.findByRole("heading", { level: 1, name: /Toolbelt/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Deck Legality Check/i })).toHaveAttribute(
      "href",
      "/toolbelt/deck-check",
    );
    expect(screen.getByRole("link", { name: /Deck Health Audit/i })).toHaveAttribute(
      "href",
      "/toolbelt/deck-audit",
    );
    expect(screen.getByRole("link", { name: /Deck Workshop/i })).toHaveAttribute(
      "href",
      "/toolbelt/workshop",
    );
    expect(screen.getByRole("link", { name: /Card Search/i })).toHaveAttribute(
      "href",
      "/toolbelt/card-search",
    );
  });

  it("omits Deck Health Audit when deck-radar is off", async () => {
    renderIndex(false);

    expect(await screen.findByRole("link", { name: /Deck Legality Check/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Deck Health Audit/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Deck Workshop/i })).toHaveAttribute(
      "href",
      "/toolbelt/workshop",
    );
    expect(screen.getByRole("link", { name: /Card Search/i })).toHaveAttribute(
      "href",
      "/toolbelt/card-search",
    );
  });
});
