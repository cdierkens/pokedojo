// @vitest-environment node
import { Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";

const searchMock = vi.hoisted(() => vi.fn());
const flags = vi.hoisted(() => ({ enabled: true }));

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Effect } = await import("effect");
  return {
    ...actual,
    CardBuilderSearchLive: Layer.succeed(actual.CardBuilderSearch, {
      search: (query: unknown) => Effect.sync(() => searchMock(query)),
    }),
  };
});

vi.mock("~/lib/feature-flags.server", () => ({
  isEnabled: async () => flags.enabled,
}));

vi.mock("~/lib/firebase.client", () => ({
  auth: {},
  ensureUser: vi.fn(),
  resetAuthBootstrap: vi.fn(),
}));

const { loader } = await import("~/routes/api.card-search");

const call = (url: string) =>
  loader({
    context: new RouterContextProvider(),
    params: {},
    pattern: "/api/card-search",
    request: new Request(`http://localhost${url}`),
    url: new URL(`http://localhost${url}`),
  });

const bodyOf = async (promise: ReturnType<typeof call>) => {
  const response = await promise;
  return response.data;
};

describe("/api/card-search loader", () => {
  it("returns a disabled envelope without querying when the flag is off", async () => {
    flags.enabled = false;
    searchMock.mockClear();
    expect(await bodyOf(call("/api/card-search?q=heal"))).toEqual({
      error: { code: "disabled", message: "Card search is unavailable." },
      ok: false,
    });
    expect(searchMock).not.toHaveBeenCalled();
  });

  it("rejects a non-standard ruleset with an invalid envelope", async () => {
    flags.enabled = true;
    expect(await bodyOf(call("/api/card-search?q=heal&ruleset=expanded"))).toMatchObject({
      error: { code: "invalid" },
      ok: false,
    });
  });

  it("returns cards results with textFacetsParams encoding", async () => {
    flags.enabled = true;
    searchMock.mockClear();
    searchMock.mockReturnValue({
      results: [],
      textFacets: {},
      totalMatching: 0,
    });
    const body = await bodyOf(call("/api/card-search?mode=cards&q=ultra&type=fire"));
    expect(body).toMatchObject({ mode: "cards", ok: true, totalMatching: 0 });
    expect(searchMock).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "cards", ruleset: "standard", text: "ultra" }),
    );
  });
});
