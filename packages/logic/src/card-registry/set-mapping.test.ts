import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { SetInfo } from "./types.js";

import { CardRepository } from "./repository.js";
import { fromLiveCode, fromTcgdexId } from "./set-mapping.js";

const TEST_SETS: readonly SetInfo[] = [
  { liveCode: "SSP", name: "Surging Sparks", releaseDate: "2024-11-08", tcgdexId: "sv08" },
  { liveCode: "TEF", name: "Temporal Forces", releaseDate: "2024-03-22", tcgdexId: "sv05" },
  { liveCode: "TWM", name: "Twilight Masquerade", releaseDate: "2024-05-24", tcgdexId: "sv06" },
];

const mockRepo = CardRepository.of({
  getAllSets: () => Effect.succeed(TEST_SETS),
  getAllStandardCardNames: () => Effect.succeed([]),
  getCard: () => Effect.die("not used in set-mapping tests"),
  getCardsByName: () => Effect.succeed([]),
  getSetByLiveCode: (liveCode: string) => {
    const found = TEST_SETS.find((s) => s.liveCode === liveCode);
    if (!found) {
      return Effect.fail({
        _tag: "SetNotFoundError" as const,
        message: `Set not found: ${liveCode}`,
        setCode: liveCode,
      });
    }
    return Effect.succeed(found);
  },
  getStandardPrintsByName: () => Effect.succeed([]),
});

const TestLayer = Layer.succeed(CardRepository, mockRepo);

function runFailWithMock<A, E>(effect: Effect.Effect<A, E, CardRepository>) {
  return Effect.runPromise(Effect.provide(effect, TestLayer).pipe(Effect.flip));
}

function runWithMock<A, E>(effect: Effect.Effect<A, E, CardRepository>) {
  return Effect.runPromise(Effect.provide(effect, TestLayer));
}

describe("fromLiveCode", () => {
  it("resolves a known set code", async () => {
    const result = await runWithMock(fromLiveCode("SSP"));
    expect(result).toEqual({
      liveCode: "SSP",
      name: "Surging Sparks",
      releaseDate: "2024-11-08",
      tcgdexId: "sv08",
    });
  });

  it("fails for unknown set code", async () => {
    const error = await runFailWithMock(fromLiveCode("FAKE"));
    expect(error).toMatchObject({
      _tag: "SetNotFoundError",
      setCode: "FAKE",
    });
  });
});

describe("fromTcgdexId", () => {
  it("resolves a known TCGdex ID", async () => {
    const result = await runWithMock(fromTcgdexId("sv05"));
    expect(result).toEqual({
      liveCode: "TEF",
      name: "Temporal Forces",
      releaseDate: "2024-03-22",
      tcgdexId: "sv05",
    });
  });

  it("fails for unknown TCGdex ID", async () => {
    const error = await runFailWithMock(fromTcgdexId("xy99"));
    expect(error).toMatchObject({
      _tag: "SetNotFoundError",
      setCode: "xy99",
    });
  });
});
