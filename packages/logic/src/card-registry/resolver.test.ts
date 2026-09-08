import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { CardReference, ResolvedCard, SetInfo } from "./types.js";

import { CardRepository } from "./repository.js";
import { resolve, resolveAll } from "./resolver.js";

const SSP_SET: SetInfo = {
  liveCode: "SSP",
  name: "Surging Sparks",
  releaseDate: "2024-11-08",
  tcgdexId: "sv08",
};

const LATIAS: ResolvedCard = {
  legality: { expanded: true, standard: true },
  name: "Latias ex",
  ref: { collectorNumber: "76", setCode: "SSP" },
  regulationMark: "H",
  set: SSP_SET,
  supertype: "Pokémon",
};

const CHIEN_PAO: ResolvedCard = {
  legality: { expanded: true, standard: true },
  name: "Chien-Pao",
  ref: { collectorNumber: "56", setCode: "SSP" },
  regulationMark: "H",
  set: SSP_SET,
  supertype: "Pokémon",
};

const CARDS: readonly ResolvedCard[] = [LATIAS, CHIEN_PAO];

const mockRepo = CardRepository.of({
  getAllSets: () => Effect.succeed([SSP_SET]),
  getAllStandardCardNames: () => Effect.succeed(CARDS.map((c) => c.name).sort()),
  getCard: (ref: CardReference) => {
    const found = CARDS.find(
      (c) => c.ref.setCode === ref.setCode && c.ref.collectorNumber === ref.collectorNumber,
    );
    if (!found) {
      return Effect.fail({
        _tag: "CardNotFoundError" as const,
        message: `Card not found: ${ref.setCode} ${ref.collectorNumber}`,
        ref,
      });
    }
    return Effect.succeed(found);
  },
  getCardsByName: (name: string) => {
    return Effect.succeed(CARDS.filter((c) => c.name === name));
  },
  getSetByLiveCode: () => Effect.succeed(SSP_SET),
  getStandardPrintsByName: () => Effect.succeed([]),
});

const TestLayer = Layer.succeed(CardRepository, mockRepo);

function runFailWithMock<A, E>(effect: Effect.Effect<A, E, CardRepository>) {
  return Effect.runPromise(Effect.provide(effect, TestLayer).pipe(Effect.flip));
}

function runWithMock<A, E>(effect: Effect.Effect<A, E, CardRepository>) {
  return Effect.runPromise(Effect.provide(effect, TestLayer));
}

describe("resolve", () => {
  it("resolves a known card reference", async () => {
    const result = await runWithMock(resolve({ collectorNumber: "76", setCode: "SSP" }));
    expect(result.name).toBe("Latias ex");
    expect(result.legality.standard).toBe(true);
    expect(result.set.name).toBe("Surging Sparks");
  });

  it("fails for unknown card reference", async () => {
    const error = await runFailWithMock(resolve({ collectorNumber: "999", setCode: "SSP" }));
    expect(error).toMatchObject({
      _tag: "CardNotFoundError",
      ref: { collectorNumber: "999", setCode: "SSP" },
    });
  });
});

describe("resolveAll", () => {
  it("resolves multiple cards in parallel", async () => {
    const refs: CardReference[] = [
      { collectorNumber: "76", setCode: "SSP" },
      { collectorNumber: "56", setCode: "SSP" },
    ];
    const results = await runWithMock(resolveAll(refs));
    expect(results).toHaveLength(2);
    expect(results[0].name).toBe("Latias ex");
    expect(results[1].name).toBe("Chien-Pao");
  });

  it("fails if any card is not found", async () => {
    const refs: CardReference[] = [
      { collectorNumber: "76", setCode: "SSP" },
      { collectorNumber: "999", setCode: "SSP" },
    ];
    const error = await runFailWithMock(resolveAll(refs));
    expect(error).toMatchObject({ _tag: "CardNotFoundError" });
  });

  it("handles empty array", async () => {
    const results = await runWithMock(resolveAll([]));
    expect(results).toHaveLength(0);
  });
});
