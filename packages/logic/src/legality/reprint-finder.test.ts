import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { CardReference, ResolvedCard, SetInfo } from "../card-registry/types.js";

import { CardRepository } from "../card-registry/repository.js";
import { findReprints } from "./reprint-finder.js";

const SSP_SET: SetInfo = {
  liveCode: "SSP",
  name: "Surging Sparks",
  releaseDate: "2024-11-08",
  tcgdexId: "sv08",
};

const CPA_SET: SetInfo = {
  liveCode: "CPA",
  name: "Champion's Path",
  releaseDate: "2020-09-25",
  tcgdexId: "swsh3.5",
};

const BRS_SET: SetInfo = {
  liveCode: "BRS",
  name: "Brilliant Stars",
  releaseDate: "2022-02-25",
  tcgdexId: "swsh9",
};

const SVI_SET: SetInfo = {
  liveCode: "SVI",
  name: "Scarlet & Violet",
  releaseDate: "2023-03-31",
  tcgdexId: "sv01",
};

// Professor's Research has multiple prints:
// CPA 62 (rotated), BRS 147 (rotated), SVI 189 (standard legal)
const PROF_RESEARCH_CPA: ResolvedCard = {
  legality: { expanded: true, standard: false },
  name: "Professor's Research",
  ref: { collectorNumber: "62", setCode: "CPA" },
  regulationMark: "D",
  set: CPA_SET,
  supertype: "Trainer",
};

const PROF_RESEARCH_BRS: ResolvedCard = {
  legality: { expanded: true, standard: false },
  name: "Professor's Research",
  ref: { collectorNumber: "147", setCode: "BRS" },
  regulationMark: "F",
  set: BRS_SET,
  supertype: "Trainer",
};

const PROF_RESEARCH_SVI: ResolvedCard = {
  legality: { expanded: true, standard: true },
  name: "Professor's Research",
  ref: { collectorNumber: "189", setCode: "SVI" },
  regulationMark: "G",
  set: SVI_SET,
  supertype: "Trainer",
};

// Guzma — only expanded prints, no standard reprint
const GUZMA: ResolvedCard = {
  legality: { expanded: true, standard: false },
  name: "Guzma",
  ref: { collectorNumber: "115", setCode: "BUS" },
  set: {
    liveCode: "BUS",
    name: "Burning Shadows",
    releaseDate: "2017-08-04",
    tcgdexId: "sm3",
  },
  supertype: "Trainer",
};

const ALL_CARDS: readonly ResolvedCard[] = [
  PROF_RESEARCH_CPA,
  PROF_RESEARCH_BRS,
  PROF_RESEARCH_SVI,
  GUZMA,
];

const mockRepo = CardRepository.of({
  getAllSets: () => Effect.succeed([SSP_SET, CPA_SET, BRS_SET, SVI_SET]),
  getAllStandardCardNames: () => Effect.succeed(ALL_CARDS.map((c) => c.name).sort()),
  getCard: (ref: CardReference) => {
    const found = ALL_CARDS.find(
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
    return Effect.succeed(ALL_CARDS.filter((c) => c.name === name));
  },
  getSetByLiveCode: () => Effect.succeed(SSP_SET),
  getStandardPrintsByName: (name: string) => {
    return Effect.succeed(ALL_CARDS.filter((c) => c.name === name));
  },
});

const TestLayer = Layer.succeed(CardRepository, mockRepo);

function runWithMock<A, E>(effect: Effect.Effect<A, E, CardRepository>) {
  return Effect.runPromise(Effect.provide(effect, TestLayer));
}

describe("findReprints", () => {
  it("finds all prints of a card name", async () => {
    const results = await runWithMock(findReprints("Professor's Research"));
    expect(results).toHaveLength(3);
  });

  it("identifies which reprints are Standard-legal", async () => {
    const results = await runWithMock(findReprints("Professor's Research"));
    const legal = results.filter((r) => r.isStandardLegal);
    expect(legal).toHaveLength(1);
    expect(legal[0].ref).toEqual({ collectorNumber: "189", setCode: "SVI" });
  });

  it("returns empty for a card with no reprints found by name", async () => {
    const results = await runWithMock(findReprints("Nonexistent Card"));
    expect(results).toHaveLength(0);
  });

  it("shows all prints as not-standard for a fully rotated card", async () => {
    const results = await runWithMock(findReprints("Guzma"));
    expect(results).toHaveLength(1);
    expect(results[0].isStandardLegal).toBe(false);
  });

  it("includes set name in reprint info", async () => {
    const results = await runWithMock(findReprints("Professor's Research"));
    const svi = results.find((r) => r.ref.setCode === "SVI");
    expect(svi?.setName).toBe("Scarlet & Violet");
  });
});
