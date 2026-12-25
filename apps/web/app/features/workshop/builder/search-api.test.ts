import { Effect, Schema } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildBuilderSearchPath,
  CardNamesApiResponseSchema,
  CardSearchApiResponseSchema,
  requestBuilderSearch,
} from "./search-api";

const result = {
  card: {
    abilities: null,
    attacks: null,
    effect: "Search your deck for a card.",
    energyType: null,
    evolveFrom: null,
    hp: null,
    image: null,
    localId: "264",
    name: "Ultra Ball",
    rarity: "Uncommon",
    regulationMark: "I",
    resistances: null,
    retreat: null,
    setId: "asc",
    setName: "Ascended Heroes",
    stage: null,
    subtypes: null,
    suffix: null,
    trainerType: "Item",
    types: null,
    weaknesses: null,
  },
  cardId: "asc-264",
  category: "Trainer",
  matchedArchetypes: [],
  matchedEntries: [],
  name: "Ultra Ball",
  playRate: 0,
  printing: {
    addable: true,
    collectorNumber: "264",
    liveCode: "ASC",
    ref: { collectorNumber: "264", setCode: "ASC" },
    setReleaseDate: "2026-01-30",
  },
  regulationMark: "I",
  score: 0,
  setName: "Ascended Heroes",
  stage: null,
  types: null,
};

const success = {
  didYouMean: [],
  matchKind: "literal",
  mode: "cards",
  ok: true,
  results: [result],
  textFacetsParams: "",
  totalMatching: 1,
};

const decode = <A>(schema: Schema.Schema<A>, body: unknown) =>
  Effect.runPromise(Effect.either(Schema.decodeUnknown(schema)(body)));

const jsonResponse = (body: unknown, ok = true) =>
  Promise.resolve({ json: () => Promise.resolve(body), ok });

describe("search API schemas", () => {
  it("decodes valid search success and error envelopes and rejects malformed ones", async () => {
    expect((await decode(CardSearchApiResponseSchema, success))._tag).toBe("Right");
    expect(
      (await decode(CardSearchApiResponseSchema, {
        error: { code: "unavailable", message: "down" },
        ok: false,
      }))._tag,
    ).toBe("Right");
    expect((await decode(CardSearchApiResponseSchema, { ...success, matchKind: undefined }))._tag).toBe("Left");
    expect((await decode(CardSearchApiResponseSchema, { ...success, didYouMean: "Ultra Ball" }))._tag).toBe("Left");
    expect(
      (await decode(CardSearchApiResponseSchema, {
        error: { code: "nope", message: "bad" },
        ok: false,
      }))._tag,
    ).toBe("Left");
    expect(
      (await decode(CardSearchApiResponseSchema, {
        ...success,
        results: [{ ...result, card: { name: "Bare" } }],
      }))._tag,
    ).toBe("Left");
  });

  it("decodes valid names envelopes and rejects malformed ones", async () => {
    expect(
      (await decode(CardNamesApiResponseSchema, { names: ["Ultra Ball"], ok: true }))._tag,
    ).toBe("Right");
    expect(
      (await decode(CardNamesApiResponseSchema, {
        error: { code: "disabled", message: "off" },
        ok: false,
      }))._tag,
    ).toBe("Right");
    expect((await decode(CardNamesApiResponseSchema, { names: [1], ok: true }))._tag).toBe("Left");
    expect(
      (await decode(CardNamesApiResponseSchema, {
        error: { code: "invalid", message: "bad" },
        ok: false,
      }))._tag,
    ).toBe("Left");
  });
});

describe("requestBuilderSearch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds a sorted cards-only URL and returns ok/disabled/error outcomes", async () => {
    const fetchMock = vi.fn()
      .mockReturnValueOnce(jsonResponse(success))
      .mockReturnValueOnce(jsonResponse({ error: { code: "disabled", message: "off" }, ok: false }))
      .mockReturnValueOnce(jsonResponse({ error: { code: "invalid", message: "bad" }, ok: false }))
      .mockReturnValueOnce(jsonResponse({ nope: true }))
      .mockReturnValueOnce(jsonResponse(null, false))
      .mockRejectedValueOnce(new Error("network"));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    const snapshot = {
      facets: { category: new Set<"energy" | "pokemon" | "trainer">(["trainer"]) },
      q: "Ultra Ball",
    };
    const path = buildBuilderSearchPath(snapshot, 10);
    const params = new URL(path, "http://localhost").searchParams;
    expect(params.get("mode")).toBe("cards");
    expect(params.get("limit")).toBe("10");
    expect(params.get("offset")).toBe("10");
    expect(params.get("q")).toBe("Ultra Ball");
    expect(params.get("cat")).toBe("trainer");

    const outcomes = await Effect.runPromise(
      Effect.forEach(
        Array.from({ length: 6 }),
        () => requestBuilderSearch(snapshot, 10, signal).pipe(Effect.map((outcome) => outcome._tag)),
      ),
    );
    expect(outcomes).toEqual(["ok", "disabled", "error", "error", "error", "error"]);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(fetchMock).toHaveBeenCalledWith(path, { signal });
  });
});
