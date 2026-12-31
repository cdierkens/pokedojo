// @vitest-environment node
import type { CardFunctionSearchResponse } from "@pokedojo/logic";
import type { ServerBuild } from "react-router";

import { CardSearchQuotaExceededError } from "@pokedojo/logic";
import { Effect } from "effect";
import { createRequestHandler } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { contentSecurityPolicy, headers as rootHeaders } from "~/root";
import {
  ErrorBoundary as routeErrorBoundary,
  headers as routeHeaders,
  loader as routeLoader,
} from "~/routes/toolbelt.card-search";

const searchMock = vi.hoisted(() => vi.fn());

vi.mock("~/features/auth/AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("~/lib/firebase.client", () => ({
  auth: {},
  ensureUser: vi.fn(),
  resetAuthBootstrap: vi.fn(),
}));
vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Layer } = await import("effect");
  return {
    ...actual,
    CardFunctionSearchLive: Layer.succeed(actual.CardFunctionSearch, { search: searchMock }),
  };
});

const build: ServerBuild = {
  assets: { entry: { imports: [], module: "/entry.client.js" }, routes: {}, url: "/manifest.js", version: "test" },
  assetsBuildDirectory: "build/client",
  entry: {
    module: {
      default: (_request, responseStatusCode, responseHeaders) =>
        new Response("ok", { headers: responseHeaders, status: responseStatusCode }),
    },
  },
  future: {},
  isSpaMode: false,
  prerender: [],
  publicPath: "/",
  routeDiscovery: { manifestPath: "/manifest.json", mode: "initial" },
  routes: {
    root: {
      caseSensitive: false,
      id: "root",
      module: { default: () => null, headers: rootHeaders },
      path: "",
    },
    "routes/toolbelt.card-search": {
      caseSensitive: false,
      id: "routes/toolbelt.card-search",
      module: {
        default: () => null,
        ErrorBoundary: routeErrorBoundary,
        headers: routeHeaders,
        loader: routeLoader,
      },
      parentId: "root",
      path: "toolbelt/card-search",
    },
  },
  ssr: true,
};

const handle = createRequestHandler(build, "development");
const get = (path: string) => handle(new Request(new URL(path, "http://localhost")));

const SECURITY_HEADERS = [
  ["content-security-policy", contentSecurityPolicy()],
  ["permissions-policy", "camera=(), microphone=(), geolocation=()"],
  ["referrer-policy", "strict-origin-when-cross-origin"],
  ["strict-transport-security", "max-age=31536000; includeSubDomains; preload"],
  ["x-content-type-options", "nosniff"],
  ["x-frame-options", "SAMEORIGIN"],
] as const;

const expectSecurityHeaders = (response: Response) => {
  for (const [name, value] of SECURITY_HEADERS) {
    expect(response.headers.get(name), name).toBe(value);
  }
};

const succeed = (response: Partial<CardFunctionSearchResponse> = {}) => {
  searchMock.mockReturnValue(
    Effect.succeed({ results: [], textFacets: {}, totalMatching: 0, ...response }),
  );
};

beforeEach(() => {
  searchMock.mockReset();
});

describe("Card Search route responses", () => {
  it("keeps quota headers and root security headers on a document 429", async () => {
    searchMock.mockReturnValue(
      Effect.fail(new CardSearchQuotaExceededError({ bucket: "uid", retryAfterSeconds: 1800 })),
    );
    const response = await get("/toolbelt/card-search?q=heal&ruleset=standard");
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("1800");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expectSecurityHeaders(response);
  });

  it("keeps quota headers on a single-fetch .data 429", async () => {
    searchMock.mockReturnValue(
      Effect.fail(new CardSearchQuotaExceededError({ bucket: "uid", retryAfterSeconds: 1800 })),
    );
    const response = await get("/toolbelt/card-search.data?q=heal&ruleset=standard");
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("1800");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps root security headers on an allowed rendered document", async () => {
    succeed();
    const response = await get("/toolbelt/card-search?fn=gust&ruleset=standard");
    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
  });

  it("keeps the materialized redirect response behavior", async () => {
    succeed({
      parsedFreeTextForVector: "heal",
      parsedTilt: "structured",
    });
    const response = await get("/toolbelt/card-search?q=heal&ruleset=standard");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toContain("/toolbelt/card-search?");
  });
});
