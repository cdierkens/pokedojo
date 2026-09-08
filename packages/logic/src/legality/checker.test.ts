import { describe, expect, it } from "vitest";

import type { ResolvedCard } from "../card-registry/types.js";

import { checkLegality } from "./checker.js";

function makeCard(overrides: Partial<ResolvedCard> = {}): ResolvedCard {
  return {
    legality: { expanded: true, standard: true },
    name: "Latias ex",
    ref: { collectorNumber: "76", setCode: "SSP" },
    regulationMark: "H",
    set: {
      liveCode: "SSP",
      name: "Surging Sparks",
      releaseDate: "2024-11-08",
      tcgdexId: "sv08",
    },
    supertype: "Pokémon",
    ...overrides,
  };
}

describe("checkLegality", () => {
  it("returns legal for a Standard-legal card", () => {
    const card = makeCard();
    const result = checkLegality(card);

    expect(result.isStandardLegal).toBe(true);
    expect(result.isExpandedLegal).toBe(true);
    expect(result.legality).toEqual({ expanded: true, standard: true });
  });

  it("returns not Standard-legal for a rotated card", () => {
    const card = makeCard({
      legality: { expanded: true, standard: false },
      name: "Professor's Research",
      ref: { collectorNumber: "62", setCode: "CPA" },
      regulationMark: "D",
      set: {
        liveCode: "CPA",
        name: "Champion's Path",
        releaseDate: "2020-09-25",
        tcgdexId: "swsh3.5",
      },
    });

    const result = checkLegality(card);

    expect(result.isStandardLegal).toBe(false);
    expect(result.isExpandedLegal).toBe(true);
  });

  it("returns not Expanded-legal for a banned card", () => {
    const card = makeCard({
      legality: { expanded: false, standard: false },
    });

    const result = checkLegality(card);

    expect(result.isStandardLegal).toBe(false);
    expect(result.isExpandedLegal).toBe(false);
  });

  it("includes card name and reference in result", () => {
    const card = makeCard({
      name: "Teal Mask Ogerpon ex",
      ref: { collectorNumber: "25", setCode: "TWM" },
    });

    const result = checkLegality(card);

    expect(result.name).toBe("Teal Mask Ogerpon ex");
    expect(result.ref).toEqual({ collectorNumber: "25", setCode: "TWM" });
  });

  it("handles cards with no regulation mark (older sets)", () => {
    const card = makeCard({
      legality: { expanded: true, standard: false },
      name: "Guzma",
      regulationMark: undefined,
      set: {
        liveCode: "BUS",
        name: "Burning Shadows",
        releaseDate: "2017-08-04",
        tcgdexId: "sm3",
      },
    });

    const result = checkLegality(card);

    expect(result.isStandardLegal).toBe(false);
    expect(result.isExpandedLegal).toBe(true);
  });

  it("handles Expanded-only card (Standard false, Expanded true)", () => {
    const card = makeCard({
      legality: { expanded: true, standard: false },
    });

    const result = checkLegality(card);

    expect(result.isStandardLegal).toBe(false);
    expect(result.isExpandedLegal).toBe(true);
  });
});
