// @vitest-environment node
import { Effect, Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

const getVerifiedEmail = vi.fn();
vi.mock("~/lib/auth/identity.server", () => ({ getVerifiedEmail }));
vi.mock("~/lib/firebase.client", () => ({ auth: {}, ensureUser: vi.fn(), resetAuthBootstrap: vi.fn() }));

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    IngestStatusQueriesLayer: Layer.succeed(actual.IngestStatusQueries, {
      listSourceStatus: () =>
        Effect.succeed([{
          activeRun: null,
          health: "healthy" as const,
          lastRun: null,
          output: { consecutiveZeroRuns: 0, lastOutputAt: null, state: "healthy" as const },
          source: "tcgdex",
        }]),
    }),
  };
});

const { loader } = await import("~/routes/showcase");

const loaderArgs = () => ({
  context: new RouterContextProvider(),
  params: {},
  pattern: "/showcase",
  request: new Request("http://localhost/showcase"),
  url: new URL("http://localhost/showcase"),
});

describe("/showcase identity gate", () => {
  afterEach(() => {
    delete process.env.SHOWCASE_OWNER_EMAIL;
  });

  it("404s when SHOWCASE_OWNER_EMAIL is unset", async () => {
    getVerifiedEmail.mockResolvedValue("chris@dierkens.dev");
    await expect(loader(loaderArgs())).rejects.toMatchObject({ status: 404 });
  });

  it("404s when the verified email does not match the owner", async () => {
    process.env.SHOWCASE_OWNER_EMAIL = "chris@dierkens.dev";
    getVerifiedEmail.mockResolvedValue("someone@else.dev");
    await expect(loader(loaderArgs())).rejects.toMatchObject({ status: 404 });
  });

  it("returns live status for the owner", async () => {
    process.env.SHOWCASE_OWNER_EMAIL = "chris@dierkens.dev";
    getVerifiedEmail.mockResolvedValue("chris@dierkens.dev");
    const result = await loader(loaderArgs());
    expect(result.status).toHaveLength(1);
    expect(result.status[0]?.source).toBe("tcgdex");
  });
});