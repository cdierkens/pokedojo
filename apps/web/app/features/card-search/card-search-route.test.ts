// @vitest-environment node
import type { CardFunctionSearchError } from "@pokedojo/db";
import type {
  CardFunctionQuery,
  CardFunctionResult,
  CardFunctionSearchResponse,
  RulesetNotPopulatedError,
} from "@pokedojo/logic";

import { CardFunctionSearchError as CardFunctionSearchErrorClass } from "@pokedojo/db";
import { RulesetNotPopulatedError as RulesetNotPopulatedErrorClass } from "@pokedojo/logic";
import { Effect } from "effect";
import { RouterContextProvider } from "react-router";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const RESULT: CardFunctionResult = {
  card: {
    abilities: null,
    attacks: null,
    effect: "Switch in 1 of your opponent's Benched Pokémon to the Active Spot.",
    energyType: null,
    evolveFrom: null,
    hp: null,
    image: null,
    localId: "114",
    name: "Boss's Orders",
    rarity: "Uncommon",
    regulationMark: "I",
    resistances: null,
    retreat: null,
    setId: "me01",
    setName: "Mega Evolution",
    stage: null,
    subtypes: null,
    suffix: null,
    trainerType: "Supporter",
    types: null,
    weaknesses: null,
  },
  cardId: "me01-114",
  category: "trainer",
  matchedArchetypes: [{ archetype: "Dragapult Dusknoir", inclusion: 0.5 }],
  matchedEntries: [
    {
      confidence: 1,
      function: "gust",
      primary: true,
      scope: "bench-to-active",
      source: "supporter",
      strength: 0.95,
      target: "opponent-pokemon",
    },
  ],
  name: "Boss's Orders",
  playRate: 0.42,
  printing: {
    addable: true,
    collectorNumber: "114",
    liveCode: "ME01",
    ref: { collectorNumber: "114", setCode: "ME01" },
    setReleaseDate: null,
  },
  regulationMark: "I",
  score: 0.9,
  setName: "Mega Evolution",
  stage: null,
  types: null,
};

const searchMock = vi.hoisted(() =>
  vi.fn<
    (query: CardFunctionQuery) => Effect.Effect<
      CardFunctionSearchResponse,
      CardFunctionSearchError | RulesetNotPopulatedError
    >
  >(),
);

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Layer } = await import("effect");
  return {
    ...actual,
    CardFunctionSearchLive: Layer.succeed(actual.CardFunctionSearch, { search: searchMock }),
  };
});

vi.mock("~/lib/firebase.client", () => ({
  auth: {},
  ensureUser: vi.fn(),
  resetAuthBootstrap: vi.fn(),
}));

const { loader } = await import("~/routes/toolbelt.card-search");

const load = (path = "/toolbelt/card-search") => {
  const url = new URL(path, "http://localhost");
  const request = new Request(url);
  return loader({
    context: new RouterContextProvider(),
    params: {},
    pattern: "/toolbelt/card-search",
    request,
    url,
  });
};

const expectData = async (promise: ReturnType<typeof load>) => {
  const result = await promise;
  if (result instanceof Response) {
    expect.fail(`expected loader data, got ${result.status} ${result.headers.get("location") ?? ""}`);
  }
  return result;
};

const consoleErrorSpy = vi.spyOn(globalThis.console, "error").mockImplementation(() => undefined);

beforeEach(() => {
  searchMock.mockReset();
  consoleErrorSpy.mockClear();
});

afterAll(() => {
  consoleErrorSpy.mockRestore();
});

describe("Card Search loader", () => {
  it("returns an empty result without querying for a blank search", async () => {
    const result = await expectData(load());

    expect(searchMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      facets: "",
      freeTextForVector: "",
      q: "",
      results: [],
      ruleset: "standard",
      textFacets: "",
      tilt: "none",
      totalMatching: 0,
    });
  });

  it("searches clicked facets directly without invoking the parser", async () => {
    searchMock.mockReturnValue(
      Effect.succeed({ results: [RESULT], textFacets: {}, totalMatching: 1 }),
    );

    const result = await expectData(load("/toolbelt/card-search?cat=trainer&fn=gust&ruleset=standard"));

    expect(searchMock).toHaveBeenCalledWith({
      facets: {
        category: new Set(["trainer"]),
        functions: new Set([{ function: "gust" }]),
      },
      facetsMaterialized: false,
      limit: 25,
      ruleset: "standard",
      text: "",
      textFacets: {},
    });
    expect(result).toEqual({
      facets: "cat=trainer&fn=gust",
      freeTextForVector: "",
      q: "",
      results: [RESULT],
      ruleset: "standard",
      textFacets: "",
      tilt: "none",
      totalMatching: 1,
    });
  });

  it("redirects a free-text query to its materialized URL carrying the parsed facets and tilt", async () => {
    searchMock.mockReturnValue(
      Effect.succeed({
        parsedFreeTextForVector: "heal a big ex",
        parsedTilt: "structured",
        results: [RESULT],
        textFacets: { functions: new Set([{ function: "heal" }]) },
        totalMatching: 1,
      }),
    );

    const result = await load("/toolbelt/card-search?q=heal%20a%20big%20ex&ruleset=standard");

    expect(searchMock).toHaveBeenCalledWith({
      facets: {},
      facetsMaterialized: false,
      limit: 25,
      ruleset: "standard",
      text: "heal a big ex",
      textFacets: {},
    });
    expect(result).toBeInstanceOf(Response);
    if (!(result instanceof Response)) {
      expect.fail("expected a redirect Response");
    }
    expect(result.status).toBe(302);
    const location = new URL(result.headers.get("location") ?? "", "http://localhost");
    expect(location.pathname).toBe("/toolbelt/card-search");
    expect(Object.fromEntries(location.searchParams)).toEqual({
      m: "1",
      pfn: "heal",
      q: "heal a big ex",
      ruleset: "standard",
      t: "structured",
    });
  });

  it("carries a rewritten vector query into the materialized redirect", async () => {
    searchMock.mockReturnValue(
      Effect.succeed({
        parsedFreeTextForVector: "heal",
        parsedTilt: "dense",
        results: [RESULT],
        textFacets: {},
        totalMatching: 1,
      }),
    );

    const result = await load("/toolbelt/card-search?q=heal%2030%20damage&ruleset=standard");

    expect(result).toBeInstanceOf(Response);
    if (!(result instanceof Response)) {
      expect.fail("expected a redirect Response");
    }
    expect(result.status).toBe(302);
    const location = new URL(result.headers.get("location") ?? "", "http://localhost");
    expect(Object.fromEntries(location.searchParams)).toEqual({
      m: "1",
      q: "heal 30 damage",
      ruleset: "standard",
      t: "dense",
      v: "heal",
    });
  });

  it("redirects a query with no parser output to a materialized URL without tilt or vector text", async () => {
    searchMock.mockReturnValue(
      Effect.succeed({ results: [RESULT], textFacets: {}, totalMatching: 1 }),
    );

    const result = await load("/toolbelt/card-search?q=heal&ruleset=standard");

    expect(result).toBeInstanceOf(Response);
    if (!(result instanceof Response)) {
      expect.fail("expected a redirect Response");
    }
    expect(result.status).toBe(302);
    const location = new URL(result.headers.get("location") ?? "", "http://localhost");
    expect(Object.fromEntries(location.searchParams)).toEqual({
      m: "1",
      q: "heal",
      ruleset: "standard",
    });
  });

  it("does not redirect when the query is already materialized", async () => {
    searchMock.mockReturnValue(
      Effect.succeed({
        parsedFreeTextForVector: "heal",
        parsedTilt: "structured",
        results: [RESULT],
        textFacets: { functions: new Set([{ function: "heal" }]) },
        totalMatching: 1,
      }),
    );

    const result = await expectData(
      load("/toolbelt/card-search?m=1&pfn=heal&q=heal&ruleset=standard&t=structured"),
    );

    expect(searchMock).toHaveBeenCalledWith({
      facets: {},
      facetsMaterialized: true,
      freeTextForVector: "",
      limit: 25,
      ruleset: "standard",
      text: "heal",
      textFacets: { functions: new Set([{ function: "heal" }]) },
      tilt: "structured",
    });
    expect(result).toEqual({
      facets: "",
      freeTextForVector: "",
      q: "heal",
      results: [RESULT],
      ruleset: "standard",
      textFacets: "pfn=heal",
      tilt: "structured",
      totalMatching: 1,
    });
  });

  it("runs count-only searches with limit 0 and returns the matching total", async () => {
    searchMock.mockReturnValue(
      Effect.succeed({ results: [], textFacets: {}, totalMatching: 12 }),
    );

    const result = await expectData(load("/toolbelt/card-search?count=1&fn=gust&ruleset=standard"));

    expect(searchMock).toHaveBeenCalledWith({
      facets: { functions: new Set([{ function: "gust" }]) },
      facetsMaterialized: true,
      freeTextForVector: "",
      limit: 0,
      ruleset: "standard",
      text: "",
      textFacets: {},
      tilt: "none",
    });
    expect(result).toEqual({
      facets: "fn=gust",
      freeTextForVector: "",
      q: "",
      results: [],
      ruleset: "standard",
      textFacets: "",
      tilt: "none",
      totalMatching: 12,
    });
  });

  it("degrades a failed count-only search to no count instead of throwing", async () => {
    searchMock.mockReturnValue(
      Effect.fail(new CardFunctionSearchErrorClass({ message: "search unavailable" })),
    );

    const result = await expectData(load("/toolbelt/card-search?count=1&fn=gust"));

    expect(result).toEqual({
      facets: "fn=gust",
      freeTextForVector: "",
      q: "",
      results: [],
      ruleset: "standard",
      textFacets: "",
      tilt: "none",
      totalMatching: undefined,
    });
  });

  it("degrades a count-only populated-ruleset failure to no count", async () => {
    searchMock.mockReturnValue(
      Effect.fail(new RulesetNotPopulatedErrorClass({ ruleset: "expanded" })),
    );

    const result = await expectData(load("/toolbelt/card-search?count=1&fn=gust&ruleset=expanded"));

    expect(result).toEqual({
      facets: "fn=gust",
      freeTextForVector: "",
      q: "",
      results: [],
      ruleset: "expanded",
      textFacets: "",
      tilt: "none",
      totalMatching: undefined,
    });
  });

  it("maps a populated-ruleset failure on a full search to a 422 response", async () => {
    searchMock.mockReturnValue(
      Effect.fail(new RulesetNotPopulatedErrorClass({ ruleset: "expanded" })),
    );

    const thrown = await load("/toolbelt/card-search?fn=gust&ruleset=expanded").catch(
      (error: unknown) => error,
    );

    expect(thrown).toBeInstanceOf(Response);
    if (!(thrown instanceof Response)) {
      expect.fail("expected a Response");
    }
    expect(thrown.status).toBe(422);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "[runLoader] RulesetNotPopulatedError:",
      expect.objectContaining({ ruleset: "expanded" }),
    );
  });
});
