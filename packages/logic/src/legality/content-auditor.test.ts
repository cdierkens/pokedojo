import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { CardReference, ResolvedCard, SetInfo } from "../card-registry/types.js";
import type { AuditRuleset } from "./types.js";

import { CardRepository } from "../card-registry/repository.js";
import { auditCards } from "./content-auditor.js";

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

const SVI_SET: SetInfo = {
  liveCode: "SVI",
  name: "Scarlet & Violet",
  releaseDate: "2023-03-31",
  tcgdexId: "sv01",
};

// Standard-legal card
const LATIAS: ResolvedCard = {
  legality: { expanded: true, standard: true },
  name: "Latias ex",
  ref: { collectorNumber: "76", setCode: "SSP" },
  regulationMark: "H",
  set: SSP_SET,
  supertype: "Pokémon",
};

// Rotated card WITH a legal reprint (warning)
const PROF_RESEARCH_CPA: ResolvedCard = {
  legality: { expanded: true, standard: false },
  name: "Professor's Research",
  ref: { collectorNumber: "62", setCode: "CPA" },
  regulationMark: "D",
  set: CPA_SET,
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

// Fully rotated card (no legal reprint = error)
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
  LATIAS,
  PROF_RESEARCH_CPA,
  PROF_RESEARCH_SVI,
  GUZMA,
];

const mockRepo = CardRepository.of({
  getAllSets: () => Effect.succeed([SSP_SET, CPA_SET, SVI_SET]),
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
  getStandardPrintsByName: () => Effect.succeed([]),
});

const TestLayer = Layer.succeed(CardRepository, mockRepo);

function runWithMock<A, E>(effect: Effect.Effect<A, E, CardRepository>) {
  return Effect.runPromise(Effect.provide(effect, TestLayer));
}

describe("auditCards", () => {
  const ruleset: AuditRuleset = "standard";

  it("passes for all-legal cards", async () => {
    const report = await runWithMock(auditCards([LATIAS], ruleset));
    expect(report.status).toBe("pass");
    expect(report.issues).toHaveLength(0);
    expect(report.cards[0].severity).toBe("ok");
    expect(report.ruleset).toBe("standard");
  });

  it("returns warning for rotated card with legal reprint", async () => {
    const report = await runWithMock(auditCards([PROF_RESEARCH_CPA], ruleset));
    expect(report.status).toBe("warnings");
    expect(report.issues).toHaveLength(1);
    expect(report.issues[0].severity).toBe("warning");
    expect(report.issues[0].hasLegalReprint).toBe(true);
    expect(report.issues[0].legalReprints.length).toBeGreaterThan(0);
  });

  it("returns error for fully rotated card (no reprint)", async () => {
    const report = await runWithMock(auditCards([GUZMA], ruleset));
    expect(report.status).toBe("errors");
    expect(report.issues).toHaveLength(1);
    expect(report.issues[0].severity).toBe("error");
    expect(report.issues[0].hasLegalReprint).toBe(false);
  });

  it("reports worst severity across all cards", async () => {
    const report = await runWithMock(
      auditCards([LATIAS, PROF_RESEARCH_CPA, GUZMA], ruleset),
    );
    expect(report.status).toBe("errors");
    expect(report.issues).toHaveLength(2);
  });

  it("includes summary text", async () => {
    const report = await runWithMock(auditCards([GUZMA], ruleset));
    expect(report.summary).toContain("1");
    expect(report.summary.length).toBeGreaterThan(0);
  });

  it("treats all cards as legal in expanded ruleset", async () => {
    const report = await runWithMock(auditCards([GUZMA], "expanded"));
    expect(report.status).toBe("pass");
    expect(report.issues).toHaveLength(0);
  });

  it("handles empty card list", async () => {
    const report = await runWithMock(auditCards([], ruleset));
    expect(report.status).toBe("pass");
    expect(report.cards).toHaveLength(0);
  });
});
