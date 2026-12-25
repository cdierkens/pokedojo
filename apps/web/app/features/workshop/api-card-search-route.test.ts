// @vitest-environment node
import { Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";

const searchMock = vi.hoisted(() => vi.fn());
const flags = vi.hoisted(() => ({ enabled: true, unavailable: false }));

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Effect } = await import("effect");
  return {
    ...actual,
    CardBuilderSearchLive: Layer.succeed(actual.CardBuilderSearch, {
      search: (query: unknown) =>
        flags.unavailable
          ? Effect.fail(new actual.CardBuilderSearchError({ message: "down" }))
          : Effect.sync(() => searchMock(query)),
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

const responseOf = async (promise: ReturnType<typeof call>) => {
  const response = await promise;
  return new Response(JSON.stringify(response.data), response.init ?? undefined);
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
    const response = await responseOf(call("/api/card-search?q=heal"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects non-standard rulesets and invalid mode, limit, and offset values with invalid envelopes", async () => {
    flags.enabled = true;
    searchMock.mockClear();
    for (const url of [
      "/api/card-search?q=heal&ruleset=expanded",
      "/api/card-search?mode=function",
      "/api/card-search?mode=nope",
      "/api/card-search?limit=25abc",
      "/api/card-search?limit=0",
      "/api/card-search?limit=101",
      "/api/card-search?offset=-1",
      "/api/card-search?offset=abc",
    ]) {
      expect(await bodyOf(call(url)), url).toMatchObject({ error: { code: "invalid" }, ok: false });
    }
    expect(searchMock).not.toHaveBeenCalled();
  });

  it("defaults limit to 10, offset to 0, and calls the Cards-only query shape", async () => {
    flags.enabled = true;
    searchMock.mockClear();
    searchMock.mockReturnValue({ didYouMean: [], matchKind: "literal", results: [], textFacets: {}, totalMatching: 0 });
    await bodyOf(call("/api/card-search?q=ultra"));
    expect(searchMock).toHaveBeenCalledWith({
      facets: {},
      limit: 10,
      offset: 0,
      ruleset: "standard",
      text: "ultra",
    });
    await bodyOf(call("/api/card-search?mode=cards&q=ultra&limit=25&offset=20&type=fire"));
    expect(searchMock).toHaveBeenLastCalledWith({
      facets: { type: new Set(["fire"]) },
      limit: 25,
      offset: 20,
      ruleset: "standard",
      text: "ultra",
    });
  });

  it("returns the Cards success envelope with match fields and no parser fields", async () => {
    flags.enabled = true;
    searchMock.mockReturnValue({
      didYouMean: ["Ultra Ball"],
      matchKind: "near",
      results: [],
      textFacets: {},
      totalMatching: 12,
    });
    const body = await bodyOf(call("/api/card-search?mode=cards&q=ultrra"));
    expect(body).toEqual({
      didYouMean: ["Ultra Ball"],
      matchKind: "near",
      mode: "cards",
      ok: true,
      results: [],
      textFacetsParams: "",
      totalMatching: 12,
    });
    expect("parsedTilt" in body).toBe(false);
    expect("parsedFreeTextForVector" in body).toBe(false);
    const response = await responseOf(call("/api/card-search?mode=cards&q=ultrra"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("maps a service failure to an unavailable envelope", async () => {
    flags.enabled = true;
    flags.unavailable = true;
    const body = await bodyOf(call("/api/card-search?q=heal"));
    flags.unavailable = false;
    expect(body).toMatchObject({ error: { code: "unavailable" }, ok: false });
  });
});
