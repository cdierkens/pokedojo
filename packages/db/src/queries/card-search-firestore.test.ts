/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mocks require type assertions */
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeCardSearch } from "./card-search-firestore.js";

// ---------------------------------------------------------------------------
// Mock helpers
// ---------------------------------------------------------------------------

function buildMockDb(
  queryResults: Record<string, unknown>[],
  docLookup?: Record<string, null | Record<string, unknown>>,
  setsDocLookup?: Record<string, null | Record<string, unknown>>,
  cardQueryError?: unknown,
) {
  const makeCardQuery = (
    filters: readonly { readonly field: string; readonly op: string; readonly value: unknown }[],
    limitCount: number,
  ): unknown => {
    const rows = queryResults.filter((data) => matchesFilters(data, filters)).slice(0, limitCount);
    return {
      get: vi.fn().mockImplementation(async () => {
        if (cardQueryError !== undefined) return Promise.reject(cardQueryError);
        return {
          docs: rows.map((data, i) => ({
            data: () => data,
            id: typeof data.docId === "string" ? data.docId : `doc-${i}`,
          })),
        };
      }),
      limit: vi.fn().mockImplementation((n: number) => makeCardQuery(filters, n)),
      where: vi.fn().mockImplementation((field: string, op: string, value: unknown) =>
        makeCardQuery([...filters, { field, op, value }], limitCount),
      ),
    };
  };

  const mockDoc = vi.fn().mockImplementation((docId: string) => {
    const data = docLookup?.[docId] ?? null;
    return {
      get: vi.fn().mockResolvedValue({
        data: () => data ?? undefined,
        exists: data !== null,
        id: docId,
      }),
    };
  });

  const mockSetDoc = vi.fn().mockImplementation((setCode: string) => {
    const data = setsDocLookup?.[setCode] ?? null;
    return {
      get: vi.fn().mockResolvedValue({
        data: () => data ?? undefined,
        exists: data !== null,
        id: setCode,
      }),
    };
  });

  const setRows = Object.entries(setsDocLookup ?? {}).flatMap(([docId, data]) =>
    data === null ? [] : [{ ...data, docId }],
  );
  const makeSetQuery = (
    filters: readonly { readonly field: string; readonly op: string; readonly value: unknown }[],
  ): unknown => {
    const rows = setRows.filter((data) => matchesFilters(data, filters));
    const query = {
      get: vi.fn().mockResolvedValue({
        docs: rows.map((data, i) => ({
          data: () => data,
          id: typeof data.docId === "string" ? data.docId : `doc-${i}`,
        })),
      }),
      where: vi.fn().mockImplementation((field: string, op: string, value: unknown) =>
        makeSetQuery([...filters, { field, op, value }]),
      ),
    };
    return query;
  };

  const mockCollection = vi.fn().mockImplementation((name: string) => {
    if (name === "sets") {
      return {
        doc: mockSetDoc,
        where: vi.fn().mockImplementation((field: string, op: string, value: unknown) =>
          makeSetQuery([{ field, op, value }]),
        ),
      };
    }
    return {
      doc: mockDoc,
      ...(makeCardQuery([], Number.POSITIVE_INFINITY) as Record<string, unknown>),
    };
  });

  return {
    collection: mockCollection,
  } as unknown as FirebaseFirestore.Firestore;
}

function matchesFilters(
  data: Record<string, unknown>,
  filters: readonly { readonly field: string; readonly op: string; readonly value: unknown }[],
): boolean {
  return filters.every(({ field, op, value }) => {
    const fieldValue = data[field];
    if (op === "==") return fieldValue === value;
    if (op === "array-contains") return Array.isArray(fieldValue) && fieldValue.includes(value);
    const numbers = typeof fieldValue === "number" && typeof value === "number";
    const strings = typeof fieldValue === "string" && typeof value === "string";
    if (op === ">=") return (numbers && fieldValue >= value) || (strings && fieldValue >= value);
    if (op === "<=") return (numbers && fieldValue <= value) || (strings && fieldValue <= value);
    if (op === ">") {
      if (field === "cardCount" && fieldValue === undefined) return true;
      return (numbers && fieldValue > value) || (strings && fieldValue > value);
    }
    if (op === "<") return (numbers && fieldValue < value) || (strings && fieldValue < value);
    return true;
  });
}

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const LEGACY_ENERGY = {
  abilities: null,
  attacks: null,
  category: "Energy",
  docId: "TWM-167",
  effect: "As long as this card is attached to a Pokémon, it provides every type of Energy but provides only 1 Energy at a time. If the Pokémon this card is attached to is Knocked Out by damage from your opponent's Pokémon, that player takes 1 fewer Prize card.",
  name: "Legacy Energy",
  regulationMark: "H",
  searchTokens: ["attached", "card", "energy", "fewer", "legacy", "prize"],
  setName: "Twilight Masquerade",
  types: null,
};

const CHARIZARD_EX = {
  abilities: [{ effect: "Once during your turn, you may look at the top 2 cards of your deck.", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy from this Pokémon.", name: "Burning Dark" }],
  category: "Pokemon",
  docId: "SSP-076",
  effect: null,
  name: "Charizard ex",
  regulationMark: "H",
  searchTokens: ["burning", "charizard", "dark", "discard", "energy", "infernal", "reign"],
  setName: "Surging Sparks",
  types: ["Fire"],
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("card-search-firestore", () => {
  describe("searchByToken", () => {
    it("returns matching cards for a single token", async () => {
      const db = buildMockDb([LEGACY_ENERGY, CHARIZARD_EX]);
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(search.searchByToken("energy"));

      expect(results).toHaveLength(2);
      expect(results[0]).toMatchObject({
        category: "Energy",
        docId: "TWM-167",
        name: "Legacy Energy",
      });
      expect(results[1]).toMatchObject({
        category: "Pokemon",
        docId: "SSP-076",
        name: "Charizard ex",
      });
    });

    it("returns empty array when no matches", async () => {
      const db = buildMockDb([]);
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(search.searchByToken("nonexistent"));

      expect(results).toHaveLength(0);
    });

    it("includes effect field in results", async () => {
      const db = buildMockDb([LEGACY_ENERGY]);
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(search.searchByToken("prize"));

      expect(results[0]?.effect).toContain("fewer Prize card");
    });

    it("includes abilities and attacks in results", async () => {
      const db = buildMockDb([CHARIZARD_EX]);
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(search.searchByToken("burning"));

      expect(results[0]?.abilities).toHaveLength(1);
      expect(results[0]?.abilities?.[0]).toMatchObject({ name: "Infernal Reign" });
      expect(results[0]?.attacks).toHaveLength(1);
      expect(results[0]?.attacks?.[0]).toMatchObject({ damage: "180", name: "Burning Dark" });
      expect(results[0]?.searchTokens).toContain("dark");
    });
  });

  describe("searchByTokens", () => {
    it("returns empty for empty token array", async () => {
      const db = buildMockDb([LEGACY_ENERGY]);
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(search.searchByTokens([]));

      expect(results).toHaveLength(0);
    });

    it("delegates to searchByToken for single token", async () => {
      const db = buildMockDb([LEGACY_ENERGY]);
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(search.searchByTokens(["prize"]));

      expect(results).toHaveLength(1);
      expect(results[0]?.name).toBe("Legacy Energy");
    });

    it("filters results by additional tokens client-side", async () => {
      // Both cards match "energy" but only Legacy Energy has "prize" in its text
      const db = buildMockDb([LEGACY_ENERGY, CHARIZARD_EX]);
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(
        search.searchByTokens(["energy", "prize"]),
      );

      expect(results).toHaveLength(1);
      expect(results[0]?.name).toBe("Legacy Energy");
    });
  });

  describe("searchByToken", () => {
    it("filters docs by array-contains token", async () => {
      const db = buildMockDb([LEGACY_ENERGY, CHARIZARD_EX]);
      const search = makeCardSearch(db);
      const results = await Effect.runPromise(search.searchByToken("prize"));
      expect(results.map((r) => r.docId)).toEqual(["TWM-167"]);
    });
  });

  describe("listStandard", () => {
    it("filters regulation mark bounds with mixed marks", async () => {
      const newer = { ...CHARIZARD_EX, docId: "SSP-100", regulationMark: "I" };
      const db = buildMockDb([LEGACY_ENERGY, CHARIZARD_EX, newer]);
      const search = makeCardSearch(db);
      const min = await Effect.runPromise(search.listStandard({ regMarkMin: "I" }));
      expect(min.map((r) => r.docId)).toEqual(["SSP-100"]);
      const range = await Effect.runPromise(search.listStandard({ regMarkMax: "H", regMarkMin: "H" }));
      expect(range.map((r) => r.docId).sort()).toEqual(["SSP-076", "TWM-167"]);
    });

    it("returns every standard-legal card, projected to full search results", async () => {
      const db = buildMockDb([LEGACY_ENERGY, CHARIZARD_EX]);
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(search.listStandard());

      expect(results.map((r) => r.docId).sort()).toEqual(["SSP-076", "TWM-167"]);
      const charizard = results.find((r) => r.docId === "SSP-076");
      expect(charizard?.types).toEqual(["Fire"]);
      expect(charizard?.attacks?.[0]?.cost).toEqual(["Fire", "Fire"]);
    });
  });

  describe("getByDocId", () => {
    it("returns the card when the document exists", async () => {
      const db = buildMockDb([], { "SSP-076": CHARIZARD_EX });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByDocId("SSP-076"));

      expect(result).not.toBeNull();
      expect(result).toMatchObject({
        category: "Pokemon",
        docId: "SSP-076",
        name: "Charizard ex",
      });
    });

    it("returns null when the document does not exist", async () => {
      const db = buildMockDb([], {});
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByDocId("XYZ-999"));

      expect(result).toBeNull();
    });
  });

  describe("extended fields", () => {
    it("projects evolveFrom, suffix, weaknesses, resistances, and dexId", async () => {
      const db = buildMockDb([], {
        "ASC-274": {
          category: "Pokemon",
          dexId: [160],
          evolveFrom: "Croconaw",
          name: "Mega Feraligatr ex",
          regulationMark: "J",
          resistances: [{ type: "Water", value: "-30" }],
          setName: "Ascended Heroes",
          suffix: "ex",
          types: ["Water"],
          weaknesses: [{ type: "Lightning", value: "×2" }],
        },
      });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByDocId("ASC-274"));

      expect(result?.evolveFrom).toBe("Croconaw");
      expect(result?.suffix).toBe("ex");
      expect(result?.dexId).toEqual([160]);
      expect(result?.weaknesses).toEqual([{ type: "Lightning", value: "×2" }]);
      expect(result?.resistances).toEqual([{ type: "Water", value: "-30" }]);
    });

    it("projects trainerType and energyType", async () => {
      const db = buildMockDb([], {
        "SV9-146": {
          category: "Trainer",
          effect: "Search your deck.",
          name: "Brock's Scouting",
          regulationMark: "I",
          setName: "Journey Together",
          trainerType: "Supporter",
        },
        "TEF-162": {
          category: "Energy",
          energyType: "Special",
          name: "Neo Upper Energy",
          setName: "Temporal Forces",
        },
      });
      const search = makeCardSearch(db);

      const trainer = await Effect.runPromise(search.getByDocId("SV9-146"));
      const energy = await Effect.runPromise(search.getByDocId("TEF-162"));

      expect(trainer?.trainerType).toBe("Supporter");
      expect(energy?.energyType).toBe("Special");
    });

    it("returns null for extended fields when absent", async () => {
      const db = buildMockDb([], {
        "SSP-076": { category: "Pokemon", name: "Charizard ex", regulationMark: "H", setName: "Surging Sparks" },
      });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByDocId("SSP-076"));

      expect(result?.evolveFrom).toBeNull();
      expect(result?.suffix).toBeNull();
      expect(result?.dexId).toBeNull();
      expect(result?.weaknesses).toBeNull();
      expect(result?.resistances).toBeNull();
      expect(result?.trainerType).toBeNull();
      expect(result?.energyType).toBeNull();
    });
  });

  describe("image resolution", () => {
    it("builds the self-hosted image URL from setId and localId", async () => {
      const db = buildMockDb([], {
        "SSP-076": {
          category: "Pokemon",
          localId: "76",
          name: "Latias ex",
          regulationMark: "H",
          setId: "sv08",
          setName: "Surging Sparks",
        },
      });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByDocId("SSP-076"));

      expect(result?.image).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/sv08/076.jpg");
    });

    it("falls back to the stored TCGdex image for legacy (non-self-hosted) sets", async () => {
      const db = buildMockDb([], {
        "SIT-123": {
          category: "Pokemon",
          image: "https://assets.tcgdex.net/en/swsh/swsh12/123",
          localId: "123",
          name: "Test Card",
          regulationMark: "G",
          setId: "swsh12",
          setName: "Silver Tempest",
        },
      });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByDocId("SIT-123"));

      expect(result?.image).toBe("https://assets.tcgdex.net/en/swsh/swsh12/123/high.webp");
    });

    it("returns null for a card missing setId", async () => {
      const db = buildMockDb([], {
        "SSP-076": {
          category: "Pokemon",
          localId: "76",
          name: "Latias ex",
          regulationMark: "H",
          setName: "Surging Sparks",
        },
      });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByDocId("SSP-076"));

      expect(result?.image).toBeNull();
    });

    it("returns null for a card missing localId", async () => {
      const db = buildMockDb([], {
        "SSP-076": {
          category: "Pokemon",
          name: "Latias ex",
          regulationMark: "H",
          setId: "sv08",
          setName: "Surging Sparks",
        },
      });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByDocId("SSP-076"));

      expect(result?.image).toBeNull();
    });
  });

  describe("getByRef", () => {
    it("resolves padding width from the set doc and returns the card face", async () => {
      const db = buildMockDb(
        [],
        { "sv08-076": { ...CHARIZARD_EX, liveCode: "SSP", localId: "076", setId: "sv08" } },
        { SSP: { cardCount: 252, liveCode: "SSP", name: "Surging Sparks", paddingWidth: 3, tcgdexId: "sv08" } },
      );
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByRef({ collectorNumber: "76", setCode: "SSP" }));

      expect(result).not.toBeNull();
      expect(result?.docId).toBe("sv08-076");
      expect(result).toMatchObject({ name: "Charizard ex", regulationMark: "H" });
    });

    it("resolves a shared live code to the parent set, not its companion", async () => {
      const db = buildMockDb(
        [],
        { "30th-001": { ...CHARIZARD_EX, localId: "001", name: "Exeggcute", setId: "30th" } },
        {
          "doc-0": { cardCount: 0, liveCode: "30C", paddingWidth: 3, tcgdexId: "30th-c" },
          "doc-1": { cardCount: 128, liveCode: "30C", paddingWidth: 3, tcgdexId: "30th" },
        },
      );
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByRef({ collectorNumber: "1", setCode: "30C" }));

      expect(result?.docId).toBe("30th-001");
    });

    it("fails when unrelated sets share a live code", async () => {
      const db = buildMockDb(
        [],
        {},
        {
          "doc-0": { cardCount: 128, liveCode: "SSP", paddingWidth: 3, tcgdexId: "sv08" },
          "doc-1": { cardCount: 30, liveCode: "SSP", paddingWidth: 3, tcgdexId: "sv09" },
        },
      );
      const search = makeCardSearch(db);

      const exit = await Effect.runPromiseExit(search.getByRef({ collectorNumber: "1", setCode: "SSP" }));

      expect(exit._tag).toBe("Failure");
    });

    it("returns null when the card does not exist", async () => {
      const db = buildMockDb([], {}, { SSP: { liveCode: "SSP", paddingWidth: 3 } });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByRef({ collectorNumber: "76", setCode: "SSP" }));

      expect(result).toBeNull();
    });

    it("returns null when the playable set doc is missing", async () => {
      const db = buildMockDb([], { "SSP-123": CHARIZARD_EX });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByRef({ collectorNumber: "123", setCode: "SSP" }));

      expect(result).toBeNull();
    });

    it("normalizes numeric attack damage to a string", async () => {
      const db = buildMockDb(
        [],
        { "SSP-076": { ...CHARIZARD_EX, attacks: [{ cost: ["Colorless"], damage: 90, name: "Tail Smash" }] } },
        { SSP: { liveCode: "SSP", paddingWidth: 3 } },
      );
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByRef({ collectorNumber: "76", setCode: "SSP" }));

      expect(result?.attacks?.[0]?.damage).toBe("90");
    });

    it("resolves a non-numeric (promo) collector number to its docId", async () => {
      const db = buildMockDb(
        [],
        { "svp-TG017": { ...CHARIZARD_EX } },
        { svp: { liveCode: "SVP", paddingWidth: 3, tcgdexId: "svp" } },
      );
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByRef({ collectorNumber: "TG017", setCode: "SVP" }));

      expect(result?.docId).toBe("svp-TG017");
    });
  });

  describe("getByRefs", () => {
    it("resolves multiple refs and returns found faces", async () => {
      const db = buildMockDb(
        [],
        {
          "sv06-167": { ...LEGACY_ENERGY, liveCode: "TWM", localId: "167", setId: "sv06" },
          "sv08-076": { ...CHARIZARD_EX, liveCode: "SSP", localId: "076", setId: "sv08" },
        },
        {
          SSP: { cardCount: 252, liveCode: "SSP", paddingWidth: 3, tcgdexId: "sv08" },
          TWM: { cardCount: 226, liveCode: "TWM", paddingWidth: 3, tcgdexId: "sv06" },
        },
      );
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(
        search.getByRefs([
          { collectorNumber: "76", setCode: "SSP" },
          { collectorNumber: "167", setCode: "TWM" },
        ]),
      );

      expect(results).toHaveLength(2);
      expect(results.map((r) => r.docId)).toEqual(["sv08-076", "sv06-167"]);
    });

    it("skips refs whose cards are missing", async () => {
      const db = buildMockDb(
        [],
        { "sv08-076": { ...CHARIZARD_EX, liveCode: "SSP", localId: "076", setId: "sv08" } },
        { SSP: { cardCount: 252, liveCode: "SSP", paddingWidth: 3, tcgdexId: "sv08" } },
      );
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(
        search.getByRefs([
          { collectorNumber: "76", setCode: "SSP" },
          { collectorNumber: "999", setCode: "SSP" },
        ]),
      );

      expect(results).toHaveLength(1);
      expect(results[0]?.docId).toBe("sv08-076");
    });
  });

  describe("listBasicEnergy", () => {
    it("returns only Normal-energy docs mapped to results", async () => {
      const db = buildMockDb([
        {
          category: "Energy",
          docId: "mee-001",
          energyType: "Normal",
          liveCode: "MEE",
          localId: "001",
          name: "Grass Energy",
          regulationMark: null,
          setId: "mee",
          setName: "Mega Evolution Energy",
        },
        {
          category: "Energy",
          docId: "sv08-001",
          energyType: "Special",
          liveCode: "SSP",
          localId: "001",
          name: "Legacy Energy",
          regulationMark: "H",
          setId: "sv08",
          setName: "Surging Sparks",
        },
      ]);
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(search.listBasicEnergy());

      expect(results.map((r) => r.docId)).toEqual(["mee-001"]);
      expect(results[0]?.regulationMark).toBeNull();
      expect(results[0]?.energyType).toBe("Normal");
    });

    it("maps a Firestore failure to CardSearchQueryError", async () => {
      const db = buildMockDb([], undefined, undefined, new Error("boom"));
      const search = makeCardSearch(db);
      const result = await Effect.runPromise(Effect.either(search.listBasicEnergy()));
      expect(result._tag).toBe("Left");
      if (result._tag === "Left") expect(result.left._tag).toBe("FirestoreUnknownError");
    });
  });
});
