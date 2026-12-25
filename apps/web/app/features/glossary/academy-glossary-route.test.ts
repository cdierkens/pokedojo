// @vitest-environment node
import type { GlossaryDoc } from "@pokedojo/types";

import { RouterContextProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fakeState = vi.hoisted(() => {
  const docs: GlossaryDoc[] = [];
  const listCalls: unknown[] = [];

  return {
    docs,
    listCalls,
    reset: () => {
      docs.length = 0;
      listCalls.length = 0;
    },
  };
});

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Effect, Layer } = await import("effect");

  return {
    ...actual,
    GlossaryQueriesLive: Layer.succeed(actual.GlossaryQueries, {
      batchUpsert: () => Effect.succeed(0),
      deleteMany: () => Effect.succeed(0),
      getById: () => Effect.die("unused"),
      list: (opts?: { readonly minConfidence?: GlossaryDoc["confidence"] }) => {
        fakeState.listCalls.push(opts);
        const order = ["extracted", "draft", "verified", "curated"] as const;
        const min = opts?.minConfidence ?? "extracted";
        const allowed = new Set(order.slice(order.indexOf(min)));
        return Effect.succeed(fakeState.docs.filter((doc) => allowed.has(doc.confidence)));
      },
      listSummaries: () => Effect.succeed([]),
      patchMetadataMany: () => Effect.succeed(0),
      search: () => Effect.die("unused"),
      upsert: () => Effect.void,
    }),
  };
});

vi.mock("~/lib/feature-flags.server", () => ({
  requireFlag: vi.fn().mockResolvedValue(undefined),
}));

const { loader } = await import("~/routes/academy.glossary");

function makeDoc(id: string, name: string, confidence: GlossaryDoc["confidence"]): GlossaryDoc {
  return {
    aliases: [],
    categories: ["mechanic"],
    confidence,
    contentMode: "plain",
    createdAt: "2026-12-25T00:00:00.000Z",
    definition: `${name} definition`,
    frequency: 0,
    id,
    lastRefinedAt: "2026-12-25T00:00:00.000Z",
    name,
    related: [],
    sourceRefs: [],
    usageContexts: [],
    weight: 0.9,
  };
}

function routeArgs(request: Request) {
  return {
    context: new RouterContextProvider(),
    params: {},
    pattern: "/academy/glossary",
    request,
    url: new URL(request.url),
  };
}

beforeEach(() => {
  fakeState.reset();
  fakeState.docs.push(
    makeDoc("curated-term", "Alpha Curated", "curated"),
    makeDoc("verified-term", "Beta Verified", "verified"),
    makeDoc("draft-term", "Draft Term", "draft"),
    makeDoc("extracted-term", "Extracted Term", "extracted"),
  );
});

describe("academy glossary loader", () => {
  it("requests verified confidence and excludes draft and extracted docs", async () => {
    const result = await loader(routeArgs(new Request("https://pokedojo.pro/academy/glossary")));

    expect(fakeState.listCalls).toEqual([{ minConfidence: "verified" }]);
    expect(result.data.concepts.map((concept) => concept.id)).toEqual([
      "curated-term",
      "verified-term",
    ]);
  });
});
