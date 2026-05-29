import { describe, expect, it } from "vitest";

import {
  findBestMatch,
  jaroSimilarity,
  jaroWinklerSimilarity,
  levenshteinDistance,
  levenshteinSimilarity,
  matchPlayerName,
  matchScore,
  nameMatches,
  normalizeName,
  normalizeTournamentId,
} from "../player-matching.js";

// ---------------------------------------------------------------------------
// normalizeName
// ---------------------------------------------------------------------------

describe("normalizeName", () => {
  it("lowercases", () => {
    expect(normalizeName("ANDREW HEDRICK")).toBe("andrew hedrick");
  });

  it("strips country suffix [US]", () => {
    expect(normalizeName("Andrew Hedrick [US]")).toBe("andrew hedrick");
  });

  it("strips country suffix [NL]", () => {
    expect(normalizeName("Jelle Meddeler [NL]")).toBe("jelle meddeler");
  });

  it("strips country suffix [CA]", () => {
    expect(normalizeName("Jack Pitcher [CA]")).toBe("jack pitcher");
  });

  it("strips trailing period (abbreviated names)", () => {
    expect(normalizeName("Andrew H.")).toBe("andrew h");
  });

  it("collapses multiple spaces", () => {
    expect(normalizeName("Andrew   Hedrick")).toBe("andrew hedrick");
  });

  it("trims whitespace", () => {
    expect(normalizeName("  Andrew Hedrick  ")).toBe("andrew hedrick");
  });

  it("handles combined normalizations", () => {
    expect(normalizeName("  JACK  PITCHER  [CA]  ")).toBe("jack pitcher");
  });

  it("returns empty for empty input", () => {
    expect(normalizeName("")).toBe("");
  });

  it("handles names with accented characters", () => {
    expect(normalizeName("Aleksander Rutowicz [PL]")).toBe("aleksander rutowicz");
  });

  it("handles names with hyphens", () => {
    expect(normalizeName("Jean-Pierre Leclerc [FR]")).toBe("jean-pierre leclerc");
  });
});

// ---------------------------------------------------------------------------
// normalizeTournamentId
// ---------------------------------------------------------------------------

describe("normalizeTournamentId", () => {
  it("strips leading zeros from numeric IDs", () => {
    expect(normalizeTournamentId("0000203")).toBe("203");
  });

  it("preserves non-zero numeric IDs", () => {
    expect(normalizeTournamentId("203")).toBe("203");
  });

  it("handles all zeros", () => {
    expect(normalizeTournamentId("0000")).toBe("0");
  });

  it("preserves hex IDs (Limitless format)", () => {
    expect(normalizeTournamentId("69e4f5f278b359b789d67061")).toBe("69e4f5f278b359b789d67061");
  });

  it("preserves mixed alphanumeric IDs", () => {
    expect(normalizeTournamentId("abc123")).toBe("abc123");
  });

  it("handles single zero", () => {
    expect(normalizeTournamentId("0")).toBe("0");
  });

  it("handles single digit", () => {
    expect(normalizeTournamentId("5")).toBe("5");
  });
});

// ---------------------------------------------------------------------------
// levenshteinDistance
// ---------------------------------------------------------------------------

describe("levenshteinDistance", () => {
  it("returns 0 for identical strings", () => {
    expect(levenshteinDistance("hello", "hello")).toBe(0);
  });

  it("returns length for empty vs non-empty", () => {
    expect(levenshteinDistance("", "hello")).toBe(5);
    expect(levenshteinDistance("hello", "")).toBe(5);
  });

  it("counts single substitution", () => {
    expect(levenshteinDistance("cat", "bat")).toBe(1);
  });

  it("counts single insertion", () => {
    expect(levenshteinDistance("cat", "cats")).toBe(1);
  });

  it("counts single deletion", () => {
    expect(levenshteinDistance("cats", "cat")).toBe(1);
  });

  it("handles transposition (2 edits)", () => {
    expect(levenshteinDistance("ab", "ba")).toBe(2);
  });

  it("real name: typo in last name", () => {
    expect(levenshteinDistance("rutledge", "rutlege")).toBe(1);
  });

  it("real name: Alexander vs Aleksander", () => {
    expect(levenshteinDistance("alexander", "aleksander")).toBe(2);
  });

  it("is symmetric", () => {
    expect(levenshteinDistance("kitten", "sitting")).toBe(
      levenshteinDistance("sitting", "kitten"),
    );
  });
});

// ---------------------------------------------------------------------------
// levenshteinSimilarity
// ---------------------------------------------------------------------------

describe("levenshteinSimilarity", () => {
  it("returns 1 for identical strings", () => {
    expect(levenshteinSimilarity("hello", "hello")).toBe(1);
  });

  it("returns 0 for completely different strings of same length", () => {
    expect(levenshteinSimilarity("abc", "xyz")).toBeCloseTo(0, 5);
  });

  it("returns 1 for both empty", () => {
    expect(levenshteinSimilarity("", "")).toBe(1);
  });

  it("handles single char difference in long string", () => {
    // "rutledge" vs "rutlege" = 1 edit / 8 max = 0.875
    expect(levenshteinSimilarity("rutledge", "rutlege")).toBeCloseTo(0.875, 2);
  });
});

// ---------------------------------------------------------------------------
// jaroSimilarity
// ---------------------------------------------------------------------------

describe("jaroSimilarity", () => {
  it("returns 1 for identical strings", () => {
    expect(jaroSimilarity("hello", "hello")).toBe(1);
  });

  it("returns 0 for completely different strings", () => {
    expect(jaroSimilarity("abc", "xyz")).toBe(0);
  });

  it("returns 0 for empty strings", () => {
    expect(jaroSimilarity("", "hello")).toBe(0);
    expect(jaroSimilarity("hello", "")).toBe(0);
  });

  it("known value: MARTHA vs MARHTA ≈ 0.944", () => {
    expect(jaroSimilarity("martha", "marhta")).toBeCloseTo(0.944, 2);
  });

  it("known value: DIXON vs DICKSONX ≈ 0.767", () => {
    expect(jaroSimilarity("dixon", "dicksonx")).toBeCloseTo(0.767, 2);
  });

  it("handles single character strings", () => {
    expect(jaroSimilarity("a", "a")).toBe(1);
    expect(jaroSimilarity("a", "b")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// jaroWinklerSimilarity
// ---------------------------------------------------------------------------

describe("jaroWinklerSimilarity", () => {
  it("returns 1 for identical strings", () => {
    expect(jaroWinklerSimilarity("hello", "hello")).toBe(1);
  });

  it("boosts score for shared prefix", () => {
    const jaro = jaroSimilarity("martha", "marhta");
    const jw = jaroWinklerSimilarity("martha", "marhta");
    expect(jw).toBeGreaterThan(jaro);
  });

  it("known value: MARTHA vs MARHTA ≈ 0.961", () => {
    expect(jaroWinklerSimilarity("martha", "marhta")).toBeCloseTo(0.961, 2);
  });

  it("no boost when no common prefix", () => {
    const jaro = jaroSimilarity("abc", "xyz");
    const jw = jaroWinklerSimilarity("abc", "xyz");
    expect(jw).toBe(jaro);
  });

  it("real name: hedrick vs hedrik (typo)", () => {
    expect(jaroWinklerSimilarity("hedrick", "hedrik")).toBeGreaterThan(0.9);
  });

  it("real name: aleksander vs alexander (transliteration)", () => {
    expect(jaroWinklerSimilarity("aleksander", "alexander")).toBeGreaterThan(0.88);
  });

  it("real name: rutledge vs rutlege (typo)", () => {
    expect(jaroWinklerSimilarity("rutledge", "rutlege")).toBeGreaterThan(0.9);
  });

  it("different names score low", () => {
    expect(jaroWinklerSimilarity("andrew hedrick", "jack pitcher")).toBeLessThan(0.7);
  });
});

// ---------------------------------------------------------------------------
// matchPlayerName — confidence levels
// ---------------------------------------------------------------------------

describe("matchPlayerName", () => {
  describe("exact matches", () => {
    it("same case", () => {
      expect(matchPlayerName("Andrew Hedrick", "Andrew Hedrick")).toBe("exact");
    });

    it("different case (YouTube ALL CAPS vs standings)", () => {
      expect(matchPlayerName("Andrew Hedrick [US]", "ANDREW HEDRICK")).toBe("exact");
    });

    it("with country suffix stripped", () => {
      expect(matchPlayerName("Preston Rutledge [US]", "Preston Rutledge")).toBe("exact");
    });

    it("both have country suffixes", () => {
      expect(matchPlayerName("Piper Lepine [CA]", "Piper Lepine [FR]")).toBe("exact");
    });
  });

  describe("first-last matches", () => {
    it("middle name difference", () => {
      expect(matchPlayerName("Andrew James Hedrick", "Andrew Hedrick")).toBe("first-last");
    });

    it("middle initial vs no middle", () => {
      expect(matchPlayerName("Andrew J. Hedrick [US]", "ANDREW HEDRICK")).toBe("first-last");
    });

    it("extra middle names in one source", () => {
      expect(matchPlayerName("Jean Pierre Martin [FR]", "Jean Martin")).toBe("first-last");
    });
  });

  describe("fuzzy matches (Jaro-Winkler)", () => {
    it("typo in last name: Rutlege vs Rutledge", () => {
      expect(matchPlayerName("Preston Rutlege", "Preston Rutledge")).toBe("fuzzy");
    });

    it("transliteration: Aleksander vs Alexander", () => {
      expect(matchPlayerName("Aleksander Rutowicz", "Alexander Rutowicz")).toBe("fuzzy");
    });

    it("minor misspelling: Hedrik vs Hedrick", () => {
      expect(matchPlayerName("Andrew Hedrik [US]", "Andrew Hedrick")).toBe("fuzzy");
    });

    it("missing letter: Moffit vs Moffitt", () => {
      expect(matchPlayerName("Nicholas Moffit [US]", "Nicholas Moffitt")).toBe("fuzzy");
    });
  });

  describe("last-only matches", () => {
    it("commentary single name vs full name", () => {
      expect(matchPlayerName("Andrew Hedrick [US]", "Hedrick")).toBe("last-only");
    });

    it("target is single name matching candidate's last", () => {
      expect(matchPlayerName("Preston Rutledge [US]", "rutledge")).toBe("last-only");
    });

    it("candidate is single name matching target's last", () => {
      expect(matchPlayerName("Hedrick", "Andrew Hedrick")).toBe("last-only");
    });
  });

  describe("no match", () => {
    it("completely different names", () => {
      expect(matchPlayerName("Andrew Hedrick", "Jack Pitcher")).toBeNull();
    });

    it("same first name, different last", () => {
      expect(matchPlayerName("Andrew Hedrick", "Andrew Smith")).toBeNull();
    });

    it("same last name, different first", () => {
      expect(matchPlayerName("Andrew Hedrick", "Bob Hedrick")).toBeNull();
    });

    it("empty strings", () => {
      expect(matchPlayerName("", "Andrew Hedrick")).toBeNull();
    });

    it("partial first name overlap", () => {
      expect(matchPlayerName("Andre Walker", "Andrew Hedrick")).toBeNull();
    });
  });

  describe("real tournament data scenarios", () => {
    it("YouTube title format vs Limitless standings", () => {
      expect(matchPlayerName("Andrew Hedrick [US]", "ANDREW HEDRICK")).toBe("exact");
    });

    it("YouTube title format vs Pokedata standings", () => {
      expect(matchPlayerName("Andrew Hedrick [US]", "Andrew Hedrick")).toBe("exact");
    });

    it("Piper Lepine (Lille video) vs standings", () => {
      expect(matchPlayerName("Piper Lepine [CA]", "PIPER LEPINE")).toBe("exact");
    });

    it("Aleksander Rutowicz (Lille video) vs standings", () => {
      expect(matchPlayerName("Aleksander Rutowicz [PL]", "ALEKSANDER RUTOWICZ")).toBe("exact");
    });

    it("Nicholas Moffitt (LA video) vs standings", () => {
      expect(matchPlayerName("Nicholas Moffitt [US]", "NICHOLAS MOFFITT")).toBe("exact");
    });

    it("Xavier Phelan (LA video) vs standings", () => {
      expect(matchPlayerName("Xavier Phelan [US]", "XAVIER PHELAN")).toBe("exact");
    });
  });
});

// ---------------------------------------------------------------------------
// matchScore — numeric scoring for tiebreaking
// ---------------------------------------------------------------------------

describe("matchScore", () => {
  it("returns 1 for identical names", () => {
    expect(matchScore("Andrew Hedrick", "Andrew Hedrick")).toBe(1);
  });

  it("exact match scores higher than typo", () => {
    const exact = matchScore("Andrew Hedrick [US]", "Andrew Hedrick");
    const typo = matchScore("Andrew Hedrik [US]", "Andrew Hedrick");
    expect(exact).toBeGreaterThan(typo);
  });

  it("close typo scores higher than distant name", () => {
    const typo = matchScore("Preston Rutlege", "Preston Rutledge");
    const different = matchScore("Andrew Hedrick", "Preston Rutledge");
    expect(typo).toBeGreaterThan(different);
  });

  it("returns 0 for empty strings", () => {
    expect(matchScore("", "Andrew Hedrick")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// nameMatches — boolean (for DecklistSource)
// ---------------------------------------------------------------------------

describe("nameMatches", () => {
  it("returns true for exact matches", () => {
    expect(nameMatches("Andrew Hedrick [US]", "ANDREW HEDRICK")).toBe(true);
  });

  it("returns true for first-last matches", () => {
    expect(nameMatches("Andrew J. Hedrick [US]", "ANDREW HEDRICK")).toBe(true);
  });

  it("returns true for fuzzy matches (typos)", () => {
    expect(nameMatches("Preston Rutlege [US]", "Preston Rutledge")).toBe(true);
  });

  it("returns true for fuzzy matches (transliteration)", () => {
    expect(nameMatches("Aleksander Rutowicz", "Alexander Rutowicz")).toBe(true);
  });

  it("returns false for last-only matches (too weak for decklist resolution)", () => {
    expect(nameMatches("Andrew Hedrick [US]", "Hedrick")).toBe(false);
  });

  it("returns false for no match", () => {
    expect(nameMatches("Andrew Hedrick", "Jack Pitcher")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// findBestMatch — pick best from a list
// ---------------------------------------------------------------------------

describe("findBestMatch", () => {
  const standings = [
    { name: "Andrew Hedrick [US]", placing: 1 },
    { name: "Jack Pitcher [CA]", placing: 2 },
    { name: "Nicholas Moffitt [US]", placing: 3 },
    { name: "Preston Rutledge [US]", placing: 4 },
    { name: "Andrew Smith [US]", placing: 42 },
  ];

  it("finds exact match", () => {
    const result = findBestMatch(standings, (s) => s.name, "ANDREW HEDRICK");
    expect(result).toEqual({ name: "Andrew Hedrick [US]", placing: 1 });
  });

  it("prefers exact over first-last", () => {
    const result = findBestMatch(standings, (s) => s.name, "Andrew Hedrick");
    expect(result?.placing).toBe(1);
  });

  it("finds fuzzy match (typo in name)", () => {
    const result = findBestMatch(standings, (s) => s.name, "PRESTON RUTLEGE");
    expect(result).toEqual({ name: "Preston Rutledge [US]", placing: 4 });
  });

  it("finds fuzzy match (misspelling)", () => {
    const result = findBestMatch(standings, (s) => s.name, "Nicholas Moffit");
    expect(result).toEqual({ name: "Nicholas Moffitt [US]", placing: 3 });
  });

  it("returns null when no match found", () => {
    const result = findBestMatch(standings, (s) => s.name, "TOTALLY UNKNOWN");
    expect(result).toBeNull();
  });

  it("returns null for last-only matches (insufficient confidence)", () => {
    const result = findBestMatch(standings, (s) => s.name, "Hedrick");
    expect(result).toBeNull();
  });

  it("finds players by YouTube title format", () => {
    const result = findBestMatch(standings, (s) => s.name, "PRESTON RUTLEDGE");
    expect(result).toEqual({ name: "Preston Rutledge [US]", placing: 4 });
  });

  it("handles empty candidates list", () => {
    const result = findBestMatch([], (s: { name: string }) => s.name, "Andrew Hedrick");
    expect(result).toBeNull();
  });

  it("uses matchScore as tiebreaker for same confidence level", () => {
    // Both "Andrew Hedrick" and "Andrew Smith" are in the list
    // "Andrew Hedrick" should be preferred when searching "ANDREW HEDRICK"
    const result = findBestMatch(standings, (s) => s.name, "ANDREW HEDRICK");
    expect(result?.name).toBe("Andrew Hedrick [US]");
  });
});
