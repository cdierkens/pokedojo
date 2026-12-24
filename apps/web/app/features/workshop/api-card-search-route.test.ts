// @vitest-environment node
import { Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { parseFacetParams, TEXT_PREFIX } from "~/features/card-search/facet-params";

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

  it("rejects a non-standard ruleset with an invalid envelope", async () => {
    flags.enabled = true;
    expect(await bodyOf(call("/api/card-search?q=heal&ruleset=expanded"))).toMatchObject({
      error: { code: "invalid" },
      ok: false,
    });
  });

  it("rejects invalid mode and limit values", async () => {
    flags.enabled = true;
    for (const url of [
      "/api/card-search?mode=nope",
      "/api/card-search?limit=25abc",
      "/api/card-search?limit=0",
      "/api/card-search?limit=101",
    ]) {
      expect(await bodyOf(call(url)), url).toMatchObject({ error: { code: "invalid" }, ok: false });
    }
  });

  it("maps a service failure to an unavailable envelope", async () => {
    flags.enabled = true;
    flags.unavailable = true;
    const body = await bodyOf(call("/api/card-search?q=heal"));
    flags.unavailable = false;
    expect(body).toMatchObject({ error: { code: "unavailable" }, ok: false });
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
    const response = await responseOf(call("/api/card-search?mode=cards&q=ultra"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("round-trips function textFacetsParams", async () => {
    flags.enabled = true;
    searchMock.mockReturnValue({
      results: [],
      textFacets: { type: new Set(["fire"]) },
      totalMatching: 0,
    });
    const body = await bodyOf(call("/api/card-search?mode=function&q=heal"));
    expect(body).toMatchObject({ mode: "function", ok: true });
    if (typeof body === "object" && body !== null && "textFacetsParams" in body && typeof body.textFacetsParams === "string") {
      expect(parseFacetParams(new URLSearchParams(body.textFacetsParams), TEXT_PREFIX)).toEqual({
        type: new Set(["fire"]),
      });
    } else {
      expect.unreachable("expected textFacetsParams");
    }
  });
});
