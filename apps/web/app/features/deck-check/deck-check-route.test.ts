// @vitest-environment node
import type { CardReference, CardRepository, ResolvedCard, SetInfo } from "@pokedojo/logic";

import { CardRepository as CardRepositoryTag } from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SAMPLE_DECK } from "~/features/toolbelt/sample-deck";

const CARD: ResolvedCard = {
  legality: { expanded: true, standard: true },
  name: "Exeggcute",
  ref: { collectorNumber: "1", setCode: "30C" },
  regulationMark: "H",
  set: {
    liveCode: "30C",
    name: "Classic Collection",
    releaseDate: "2026-10-01",
    tcgdexId: "30th-c",
  },
  supertype: "Pokémon",
};

const noCards: readonly ResolvedCard[] = [];
const noNames: readonly string[] = [];
const noSets: readonly SetInfo[] = [];

const getCard = vi.fn((_ref: CardReference) => Effect.succeed(CARD));

const repo: CardRepository = {
  getAllSets: () => Effect.succeed(noSets),
  getAllStandardCardNames: () => Effect.succeed(noNames),
  getCard,
  getCardsByName: () => Effect.succeed(noCards),
  getSetByLiveCode: () => Effect.die("unused"),
  getStandardPrintsByName: () => Effect.succeed(noCards),
};

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    CardRepositoryLive: Layer.succeed(CardRepositoryTag, repo),
  };
});

vi.mock("~/lib/firebase.client", () => ({
  auth: {},
  ensureUser: vi.fn(),
  resetAuthBootstrap: vi.fn(),
}));

const { action } = await import("~/routes/toolbelt.deck-check");

const callAction = (decklist: string) => {
  const body = new FormData();
  body.set("decklist", decklist);
  const request = new Request("http://localhost/toolbelt/deck-check", { body, method: "POST" });
  return action({
    context: new RouterContextProvider(),
    params: {},
    pattern: "/toolbelt/deck-check",
    request,
    url: new URL(request.url),
  });
};

beforeEach(() => {
  getCard.mockClear();
});

describe("Deck Legality Check action", () => {
  it("returns line details and skips card lookups for headerless malformed input", async () => {
    const result = await callAction("4 Exeggcute SVI 1");

    expect(result).toHaveProperty("error");
    expect(result).not.toHaveProperty("cards");
    expect(result).toMatchObject({
      error: expect.stringContaining("Line 1"),
    });
    expect(result).toMatchObject({
      error: expect.stringContaining("4 Exeggcute SVI 1"),
    });
    expect(getCard).not.toHaveBeenCalled();
  });

  it("returns line details and skips card lookups for a malformed line after a section header", async () => {
    const result = await callAction("Pokémon: 2\n2 Boss's Orders PAL");

    expect(result).toHaveProperty("error");
    expect(result).not.toHaveProperty("cards");
    expect(result).toMatchObject({
      error: expect.stringContaining("Line 2"),
    });
    expect(result).toMatchObject({
      error: expect.stringContaining("2 Boss's Orders PAL"),
    });
    expect(getCard).not.toHaveBeenCalled();
  });

  it("includes a valid 30C card in results", async () => {
    const result = await callAction("Pokémon: 4\n4 Exeggcute 30C 1");

    expect(getCard).toHaveBeenCalledWith({ collectorNumber: "1", setCode: "30C" });
    expect(result).toMatchObject({
      cards: [
        {
          collectorNumber: "1",
          count: 4,
          isExpandedLegal: true,
          isStandardLegal: true,
          name: "Exeggcute",
          regulationMark: "H",
          setCode: "30C",
        },
      ],
      parsed: { errors: [] },
      summary: { total: 4 },
    });
  });

  it("accepts the shared 60-card sample deck and skips getCard for basic Energies", async () => {
    const result = await callAction(SAMPLE_DECK.body);

    expect(getCard).toHaveBeenCalledTimes(19);
    expect(getCard).not.toHaveBeenCalledWith({ collectorNumber: "10", setCode: "SVE" });
    expect(getCard).not.toHaveBeenCalledWith({ collectorNumber: "5", setCode: "SVE" });
    expect(getCard).not.toHaveBeenCalledWith({ collectorNumber: "7", setCode: "SVE" });
    expect(result).toMatchObject({
      parsed: { errors: [] },
      summary: { deckSizeValid: true, rotated: 0, standardLegal: 60, total: 60, unknown: 0 },
    });
    if (!("cards" in result) || result.cards === undefined) {
      expect.fail("expected cards in result");
    }
    expect(result.cards).toHaveLength(22);
    const basicEnergies = result.cards.filter((card) =>
      ["Basic Darkness Energy", "Basic Fire Energy", "Basic Psychic Energy"].includes(card.name),
    );
    expect(basicEnergies).toHaveLength(3);
    expect(basicEnergies.every((card) => card.isStandardLegal === true)).toBe(true);
  });
});
