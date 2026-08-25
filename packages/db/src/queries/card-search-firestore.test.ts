/* eslint-disable @typescript-eslint/consistent-type-assertions, @typescript-eslint/no-explicit-any -- Firestore SDK mocks require type assertions */
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeCardSearch } from "./card-search-firestore.js";

// ---------------------------------------------------------------------------
// Mock helpers
// ---------------------------------------------------------------------------

function buildMockDb(queryResults: Record<string, unknown>[], docLookup?: Record<string, null | Record<string, unknown>>) {
  const mockLimit = vi.fn().mockReturnThis();
  const mockGet = vi.fn().mockResolvedValue({
    docs: queryResults.map((data, i) => ({
      data: () => data,
      id: (data as any).docId ?? `doc-${i}`,
    })),
  });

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

  const mockCollection = vi.fn().mockReturnValue({
    doc: mockDoc,
    get: mockGet,
    limit: mockLimit,
    where: vi.fn().mockReturnValue({
      get: mockGet,
      limit: vi.fn().mockReturnValue({ get: mockGet }),
      where: vi.fn().mockReturnValue({
        get: mockGet,
        limit: vi.fn().mockReturnValue({ get: mockGet }),
      }),
    }),
  });

  return {
    collection: mockCollection,
  } as unknown as FirebaseFirestore.Firestore;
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

  describe("listStandard", () => {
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
    it("appends the high.webp variant to TCGdex base image URLs", async () => {
      const db = buildMockDb([], {
        "SSP-076": {
          category: "Pokemon",
          image: "https://assets.tcgdex.net/en/sv/sv08/076",
          name: "Latias ex",
          regulationMark: "H",
          setName: "Surging Sparks",
        },
      });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByDocId("SSP-076"));

      expect(result?.image).toBe("https://assets.tcgdex.net/en/sv/sv08/076/high.webp");
    });

    it("leaves already-resolvable image URLs untouched", async () => {
      const db = buildMockDb([], {
        "SSP-076": {
          category: "Pokemon",
          image: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
          name: "Latias ex",
          regulationMark: "H",
          setName: "Surging Sparks",
        },
      });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByDocId("SSP-076"));

      expect(result?.image).toBe("https://assets.tcgdex.net/en/sv/sv08/076/high.webp");
    });
  });
});
