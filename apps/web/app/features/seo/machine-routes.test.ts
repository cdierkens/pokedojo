import { RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loader as feedLoader } from "~/routes/feed[.]xml";
import { loader as llmsLoader } from "~/routes/llms[.]txt";
import { loader as robotsLoader } from "~/routes/robots[.]txt";

function routeArgs(request: Request) {
  return {
    context: new RouterContextProvider(),
    params: {},
    pattern: "/",
    request,
    url: new URL(request.url),
  };
}

beforeEach(() => {
  vi.stubEnv("POKEDOJO_ENV", "production");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("machine-readable routes", () => {
  it("serves an RSS feed with recent article items and the right content type", async () => {
    const response = await feedLoader(routeArgs(new Request("https://pokedojo.pro/feed.xml")));
    const xml = await response.text();

    expect(response.headers.get("Content-Type")).toBe("application/rss+xml");
    expect(response.headers.get("Cache-Control")).toContain("max-age=3600");
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain("<title>Deck Building Basics</title>");
    expect(xml).toContain("<link>https://pokedojo.pro/articles/deck-building-basics</link>");
    expect(xml).toContain("<guid>https://pokedojo.pro/articles/deck-building-basics</guid>");
  });

  it("serves llms.txt with enabled routes and gates flag-off surfaces in production", async () => {
    const response = await llmsLoader(
      routeArgs(new Request("https://pokedojo.pro/llms.txt")),
    );
    const body = await response.text();

    expect(response.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(body).toContain("# PokeDojo");
    expect(body).toContain("## Content Sections");
    expect(body).toContain("[Articles](https://pokedojo.pro/articles)");
    expect(body).toContain("[Academy](https://pokedojo.pro/academy)");
    expect(body).toContain("[Card Search](https://pokedojo.pro/toolbelt/card-search)");
    expect(body).not.toContain("[Dojo]");
    expect(body).not.toContain("[Gyms]");
    expect(body).not.toContain("[Deck Audit]");
    expect(body).toContain("[Sitemap](https://pokedojo.pro/sitemap.xml)");
  });

  it("includes flag-gated routes in llms.txt on dev hosts", async () => {
    const response = await llmsLoader(routeArgs(new Request("http://localhost/llms.txt")));
    const body = await response.text();

    expect(body).toContain("[Dojo](https://pokedojo.pro/dojo)");
    expect(body).toContain("[Gyms](https://pokedojo.pro/gyms)");
    expect(body).toContain("[Deck Audit](https://pokedojo.pro/toolbelt/deck-audit)");
  });

  it("disallows all crawlers on dev hosts and serves the production rules elsewhere", async () => {
    const dev = await robotsLoader(
      routeArgs(new Request("https://dev.pokedojo.pro/robots.txt")),
    );
    expect(await dev.text()).toBe("User-agent: *\nDisallow: /");
    expect(dev.headers.get("Content-Type")).toBe("text/plain");

    const production = await robotsLoader(
      routeArgs(new Request("https://pokedojo.pro/robots.txt")),
    );
    const body = await production.text();
    expect(body).toContain("User-agent: *\nAllow: /");
    expect(body).toContain("User-agent: GPTBot\nDisallow: /");
    expect(body).toContain("Sitemap: https://pokedojo.pro/sitemap.xml");
    expect(production.headers.get("Content-Type")).toBe("text/plain");
  });
});
