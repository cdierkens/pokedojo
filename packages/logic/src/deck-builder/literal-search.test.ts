import { describe, expect, it } from "vitest";

import type { BuilderCardInput } from "./literal-search.js";

import {
  comparePrintingResults,
  didYouMeanNames,
  isExactLiteralMatch,
  isPreparedExactLiteralMatch,
  matchesLiteralCardQuery,
  matchesPreparedLiteralCardQuery,
  nearLiteralMatchDistance,
  nearPreparedLiteralMatchDistance,
  prepareBuilderCard,
  prepareLiteralQuery,
  setReleaseDateForSetId,
} from "./literal-search.js";
import { normalizeCardQueryTokens, normalizeCardSearchText } from "./normalize.js";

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

describe("normalization", () => {
  it("folds diacritics, apostrophes, punctuation, and whitespace", () => {
    expect(normalizeCardSearchText("Pokémon")).toBe("pokemon");
    expect(normalizeCardSearchText("Professor's Research")).toBe("professors research");
    expect(normalizeCardSearchText("Professors Research")).toBe("professors research");
    expect(normalizeCardSearchText("Farfetch'd")).toBe("farfetchd");
    expect(normalizeCardSearchText("Farfetchd")).toBe("farfetchd");
    expect(normalizeCardSearchText("PR-SW")).toBe("pr sw");
    expect(normalizeCardSearchText("Basic {G} Energy")).toBe("basic g energy");
    expect(normalizeCardSearchText("  ultra---ball  ")).toBe("ultra ball");
  });

  it("splits raw whitespace tokens before normalizing each token", () => {
    expect(normalizeCardQueryTokens("Professor's Research")).toEqual(["professors", "research"]);
    expect(normalizeCardQueryTokens("PR-SW")).toEqual(["pr sw"]);
    expect(normalizeCardQueryTokens("!!!")).toEqual([]);
    expect(normalizeCardQueryTokens("   ")).toEqual([]);
  });
});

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

  it("matches folded accents, apostrophes, and punctuation", () => {
    const professor = card({ docId: "sv08-122", name: "Professor's Research" });
    const pokemon = card({ docId: "sv08-123", name: "Pokémon Catcher" });
    const farfetchd = card({ docId: "sv08-124", name: "Farfetch'd" });
    expect(matchesLiteralCardQuery(professor, "professors research")).toBe(true);
    expect(matchesLiteralCardQuery(professor, "professor's research")).toBe(true);
    expect(matchesLiteralCardQuery(pokemon, "pokemon catcher")).toBe(true);
    expect(matchesLiteralCardQuery(pokemon, "pokémon catcher")).toBe(true);
    expect(matchesLiteralCardQuery(farfetchd, "farfetchd")).toBe(true);
    expect(matchesLiteralCardQuery(card({ name: "Ultra Ball" }), "ultra-ball")).toBe(true);
  });

  it("matches searchTokens-only queries", () => {
    expect(matchesLiteralCardQuery(card({ name: "Potion", searchTokens: ["heal"], setName: "Base" }), "heal")).toBe(true);
  });

  it("detects exact matches and rejects exact match for empty text", () => {
    expect(isExactLiteralMatch(card(), "Ultra Ball")).toBe(true);
    expect(isExactLiteralMatch(card(), "SSP 76")).toBe(true);
    expect(isExactLiteralMatch(card(), "SSP 076")).toBe(true);
    expect(isExactLiteralMatch(card(), "76")).toBe(true);
    expect(isExactLiteralMatch(card(), "ultra")).toBe(false);
    expect(isExactLiteralMatch(card(), "   ")).toBe(false);
    expect(isExactLiteralMatch(card({ name: "Professor's Research" }), "professors research")).toBe(true);
    expect(isExactLiteralMatch(card({ name: "Farfetch'd" }), "farfetchd")).toBe(true);
  });

  it("resolves release dates from the set catalog by TCGdex set id", () => {
    expect(setReleaseDateForSetId("sv08")).toBe("2024-11-08");
    expect(setReleaseDateForSetId("not-a-set")).toBeNull();
    expect(setReleaseDateForSetId(null)).toBeNull();
  });
});

describe("nearLiteralMatchDistance", () => {
  it("scores small misspellings within per-token thresholds", () => {
    expect(nearLiteralMatchDistance(card(), "ultrra ball")).toBe(1);
    expect(nearLiteralMatchDistance(card({ name: "Professor's Research" }), "profesor research")).toBe(2);
    expect(nearLiteralMatchDistance(card(), "Ultra Ball")).toBe(0);
    expect(nearLiteralMatchDistance(card(), "zzzzz ball")).toBeNull();
    expect(nearLiteralMatchDistance(card(), "xyz ball")).toBeNull();
    expect(nearLiteralMatchDistance(card(), "")).toBeNull();
  });

  it("allows distance 1 for 4-5 character tokens and distance 2 for 6+ tokens only", () => {
    const four = card({ name: "Aura" });
    expect(nearLiteralMatchDistance(four, "aurx")).toBe(1);
    expect(nearLiteralMatchDistance(four, "aurxy")).toBeNull();
    const five = card({ name: "Auras" });
    expect(nearLiteralMatchDistance(five, "aurxs")).toBe(1);
    expect(nearLiteralMatchDistance(five, "aurzz")).toBeNull();
    const six = card({ name: "Abcdef" });
    expect(nearLiteralMatchDistance(six, "abcdxx")).toBe(2);
    expect(nearLiteralMatchDistance(six, "abcxxx")).toBeNull();
  });

  it("reuses prepared query and card fields with identical strict, near, and exact results", () => {
    const query = prepareLiteralQuery("ultrra ball");
    const prepared = prepareBuilderCard(card());
    expect(matchesPreparedLiteralCardQuery(prepared, query)).toBe(false);
    expect(nearPreparedLiteralMatchDistance(prepared, query)).toBe(1);
    expect(isPreparedExactLiteralMatch(prepared, query)).toBe(false);
    const folded = prepareLiteralQuery("professors research");
    const professor = prepareBuilderCard(card({ name: "Professor's Research" }));
    expect(matchesPreparedLiteralCardQuery(professor, folded)).toBe(true);
    expect(isPreparedExactLiteralMatch(professor, folded)).toBe(true);
    expect(nearPreparedLiteralMatchDistance(professor, folded)).toBe(0);
    const exactCode = prepareLiteralQuery("SSP 76");
    expect(isPreparedExactLiteralMatch(prepared, exactCode)).toBe(true);
  });

  it("counts tokens that match strict fields as zero cost", () => {
    expect(nearLiteralMatchDistance(card(), "ultrra SSP 76")).toBe(1);
  });
});

describe("didYouMeanNames", () => {
  it("returns unique names in input order capped at three", () => {
    expect(
      didYouMeanNames(
        [
          { name: "Ultra Ball" },
          { name: "Ultra Ball" },
          { name: "Nest Ball" },
          { name: "Ultra Ball ex" },
          { name: "Dusk Ball" },
        ],
      ),
    ).toEqual(["Ultra Ball", "Nest Ball", "Ultra Ball ex"]);
    expect(didYouMeanNames([{ name: "A" }, { name: "B" }, { name: "C" }, { name: "D" }], 2)).toEqual(["A", "B"]);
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
});
