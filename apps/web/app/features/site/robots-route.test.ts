// @vitest-environment node
import { RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loader } from "~/routes/robots[.]txt";

const loadRobots = (url: string) => {
  const request = new Request(url);
  return loader({
    context: new RouterContextProvider(),
    params: {},
    pattern: "/robots.txt",
    request,
    url: new URL(request.url),
  });
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("robots.txt dev context", () => {
  it("does not disallow a dev host in production", async () => {
    vi.stubEnv("POKEDOJO_ENV", "prod");
    vi.stubEnv("NODE_ENV", "production");
    const response = await loadRobots("https://dev.pokedojo.pro/robots.txt");
    const text = await response.text();
    expect(text.startsWith("User-agent: *\nDisallow: /")).toBe(false);
    expect(text).toContain("Allow: /");
  });

  it("disallows crawlers when POKEDOJO_ENV is dev", async () => {
    vi.stubEnv("POKEDOJO_ENV", "dev");
    vi.stubEnv("NODE_ENV", "production");
    const response = await loadRobots("https://pokedojo.pro/robots.txt");
    expect((await response.text()).startsWith("User-agent: *\nDisallow: /")).toBe(true);
  });
});
