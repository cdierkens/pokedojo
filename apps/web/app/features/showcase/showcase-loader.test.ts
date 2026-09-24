// @vitest-environment node
import { Effect, Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

const getVerifiedUid = vi.fn();
vi.mock("~/lib/auth/identity.server", () => ({ getVerifiedUid }));
vi.mock("~/lib/firebase.client", () => ({ auth: {}, ensureUser: vi.fn(), resetAuthBootstrap: vi.fn() }));

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    IngestStatusQueriesLayer: Layer.succeed(actual.IngestStatusQueries, {
      listSourceStatus: () =>
        Effect.succeed([{ activeRun: null, health: "healthy" as const, lastRun: null, source: "tcgdex" }]),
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
    delete process.env.SHOWCASE_OWNER_UID;
  });

  it("404s when SHOWCASE_OWNER_UID is unset", async () => {
    getVerifiedUid.mockResolvedValue("owner");
    await expect(loader(loaderArgs())).rejects.toMatchObject({ status: 404 });
  });

  it("404s when the verified uid does not match the owner", async () => {
    process.env.SHOWCASE_OWNER_UID = "owner";
    getVerifiedUid.mockResolvedValue("someone-else");
    await expect(loader(loaderArgs())).rejects.toMatchObject({ status: 404 });
  });

  it("returns live status for the owner", async () => {
    process.env.SHOWCASE_OWNER_UID = "owner";
    getVerifiedUid.mockResolvedValue("owner");
    const result = await loader(loaderArgs());
    expect(result.status).toHaveLength(1);
    expect(result.status[0]?.source).toBe("tcgdex");
  });
});