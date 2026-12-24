import { describe, expect, it } from "vitest";

import type { BuilderCardInput } from "./literal-search.js";

import { comparePrintingResults, isExactLiteralMatch, matchesLiteralCardQuery, setReleaseDateForSetId } from "./literal-search.js";

const base = {
  abilities: null,
  attacks: null,
  category: "Trainer",
  docId: "sv08-076",
  energyType: null,
  entries: [],
  hp: null,
  liveCode: "SSP",
  localId: "076",
  name: "Ultra Ball",
  rarity: "Uncommon",
  regulationMark: "H",
  resistances: null,
  retreat: null,
  searchTokens: ["ultra", "ball"],
  setId: "sv08",
  setName: "Surging Sparks",
  setReleaseDate: null,
  stage: null,
  suffix: null,
  trainerType: "Item",
  types: null,
  weaknesses: null,
} satisfies BuilderCardInput;

const card = (overrides: Partial<BuilderCardInput> = {}): BuilderCardInput => ({ ...base, ...overrides });

describe("matchesLiteralCardQuery", () => {
  it("matches name tokens, set code/name, collector number, and search tokens with AND semantics", () => {
    expect(matchesLiteralCardQuery(card(), "")).toBe(true);
    expect(matchesLiteralCardQuery(card(), "ultra ball")).toBe(true);
    expect(matchesLiteralCardQuery(card(), "SSP 76")).toBe(true);
    expect(matchesLiteralCardQuery(card(), "76")).toBe(true);
    expect(matchesLiteralCardQuery(card(), "076")).toBe(true);
    expect(matchesLiteralCardQuery(card(), "surging")).toBe(true);
    expect(matchesLiteralCardQuery(card(), "ultra fire")).toBe(false);
    expect(matchesLiteralCardQuery(card(), "SSP 58")).toBe(false);
  });

  it("detects exact matches and rejects exact match for empty text", () => {
    expect(isExactLiteralMatch(card(), "Ultra Ball")).toBe(true);
    expect(isExactLiteralMatch(card(), "SSP 76")).toBe(true);
    expect(isExactLiteralMatch(card(), "SSP 076")).toBe(true);
    expect(isExactLiteralMatch(card(), "76")).toBe(true);
    expect(isExactLiteralMatch(card(), "ultra")).toBe(false);
    expect(isExactLiteralMatch(card(), "   ")).toBe(false);
  });
});

describe("comparePrintingResults", () => {
  it("orders exact first, then newest release date, regulation mark, set name, collector, docId", () => {
    const newer: BuilderCardInput = card({ docId: "b-1", setReleaseDate: "2026-01-01" });
    const older: BuilderCardInput = card({ docId: "a-1", setReleaseDate: "2025-01-01" });
    const unknown: BuilderCardInput = card({ docId: "c-1", setReleaseDate: null });
    const exact: BuilderCardInput = card({ docId: "z-9", setReleaseDate: "2024-01-01" });

    expect(comparePrintingResults(exact, newer, { exactA: true, exactB: false })).toBeLessThan(0);
    expect(comparePrintingResults(newer, older, { exactA: false, exactB: false })).toBeLessThan(0);
    expect(comparePrintingResults(older, unknown, { exactA: false, exactB: false })).toBeLessThan(0);
    expect(
      comparePrintingResults(
        card({ docId: "a-2", regulationMark: "I", setReleaseDate: "2025-01-01" }),
        card({ docId: "a-1", regulationMark: "H", setReleaseDate: "2025-01-01" }),
        { exactA: false, exactB: false },
      ),
    ).toBeLessThan(0);
  });

  it("breaks remaining ties by set name, collector, and docId", () => {
    const baseCompare = { exactA: false, exactB: false };
    expect(
      comparePrintingResults(
        card({ docId: "a", localId: "001", name: "A", setName: "Alpha", setReleaseDate: "2025-01-01" }),
        card({ docId: "b", localId: "001", name: "B", setName: "Beta", setReleaseDate: "2025-01-01" }),
        baseCompare,
      ),
    ).toBeLessThan(0);
    expect(
      comparePrintingResults(
        card({ docId: "a", localId: "001", setName: "Same", setReleaseDate: "2025-01-01" }),
        card({ docId: "b", localId: "002", setName: "Same", setReleaseDate: "2025-01-01" }),
        baseCompare,
      ),
    ).toBeLessThan(0);
    expect(
      comparePrintingResults(
        card({ docId: "a", localId: "001", setName: "Same", setReleaseDate: "2025-01-01" }),
        card({ docId: "b", localId: "001", setName: "Same", setReleaseDate: "2025-01-01" }),
        baseCompare,
      ),
    ).toBeLessThan(0);
  });

  it("matches searchTokens-only queries", () => {
    expect(matchesLiteralCardQuery(card({ name: "Potion", searchTokens: ["heal"], setName: "Base" }), "heal")).toBe(true);
  });

  it("resolves release dates from the set catalog by TCGdex set id", () => {
    expect(setReleaseDateForSetId("sv08")).toBe("2024-11-08");
    expect(setReleaseDateForSetId("not-a-set")).toBeNull();
    expect(setReleaseDateForSetId(null)).toBeNull();
  });
});
