/* eslint-disable @typescript-eslint/consistent-type-assertions, @typescript-eslint/no-explicit-any -- Firestore SDK mocks require type assertions */
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeCardRepository } from "./card-repository-firestore.js";

// ---------------------------------------------------------------------------
// Mock helpers
// ---------------------------------------------------------------------------

function buildMockDb(options: {
  cardDocs?: Record<string, Record<string, unknown>>;
  queryResults?: Record<string, unknown>[];
  setDocs?: Record<string, Record<string, unknown>>;
  setQueryResults?: Record<string, unknown>[];
}) {
  const { cardDocs = {}, queryResults, setDocs = {}, setQueryResults } = options;

  const mockCollection = (collectionName: string) => {
    const docs = collectionName === "sets" ? setDocs : cardDocs;
    const rows = collectionName === "sets"
      ? (setQueryResults ?? Object.entries(setDocs).map(([docId, data]) => ({ ...data, docId })))
      : (queryResults ?? []);

    const makeQuery = (
      filters: readonly { readonly field: string; readonly op: string; readonly value: unknown }[],
    ): unknown => {
      const query = {
        get: vi.fn().mockResolvedValue({
          docs: rows
            .filter((data) => matchesFilters(data, filters))
            .map((data, i) => ({
              data: () => data,
              exists: true,
              id: docIdFromData(data, i),
            })),
          empty: rows.filter((data) => matchesFilters(data, filters)).length === 0,
        }),
        where: vi.fn().mockImplementation((field: string, op: string, value: unknown) =>
          makeQuery([...filters, { field, op, value }]),
        ),
      };
      return query;
    };

    return {
      doc: (id: string) => ({
        get: vi.fn().mockResolvedValue({
          data: () => docs[id],
          exists: id in docs,
          id,
        }),
      }),
      get: vi.fn().mockResolvedValue({
        docs: Object.entries(docs).map(([id, data]) => ({
          data: () => data,
          exists: true,
          id,
        })),
        empty: Object.keys(docs).length === 0,
      }),
      where: vi.fn().mockImplementation((field: string, op: string, value: unknown) =>
        makeQuery([{ field, op, value }]),
      ),
    };
  };

  return {
    collection: vi.fn().mockImplementation(mockCollection),
  } as unknown as FirebaseFirestore.Firestore;
}

function docIdFromData(data: Record<string, unknown>, index: number): string {
  return typeof data.docId === "string" ? data.docId : `doc-${index}`;
}

function matchesFilters(
  data: Record<string, unknown>,
  filters: readonly { readonly field: string; readonly op: string; readonly value: unknown }[],
): boolean {
  return filters.every(({ field, op, value }) => {
    const fieldValue = data[field];
    if (op === "==") return fieldValue === value;
    if (op === ">") {
      if (field === "cardCount" && fieldValue === undefined) return true;
      return typeof fieldValue === "number" && typeof value === "number" && fieldValue > value;
    }
    if (op === ">=") return typeof fieldValue === "string" && typeof value === "string" && fieldValue >= value;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("card-repository-firestore", () => {
  describe("getCard", () => {
    it("resolves a card with set padding", async () => {
      const db = buildMockDb({
        cardDocs: {
          "sv08-076": {
            category: "Pokemon",
            name: "Latias ex",
            rarity: "Double Rare",
            regulationMark: "H",
          },
        },
        setQueryResults: [{
          docId: "sv08",
          liveCode: "SSP",
          name: "Surging Sparks",
          paddingWidth: 3,
          releaseDate: "2024-11-08",
          tcgdexId: "sv08",
        }],
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(
        repo.getCard({ collectorNumber: "76", setCode: "SSP" }),
      );

      expect(result.name).toBe("Latias ex");
      expect(result.ref).toEqual({ collectorNumber: "76", setCode: "SSP" });
      expect(result.legality.standard).toBe(true);
      expect(result.regulationMark).toBe("H");
      expect(result.rarity).toBe("Double Rare");
      expect(result.set.name).toBe("Surging Sparks");
      expect(result.supertype).toBe("Pokémon");
    });

    it("projects attacks and abilities from the card doc", async () => {
      const db = buildMockDb({
        cardDocs: {
          "TEF-121": {
            abilities: [
              { effect: "Draw a card.", name: "Handy Ability" },
              // Missing `effect` — should default to empty string, not crash.
              { name: "Silent Ability" },
            ],
            attacks: [
              { effect: "Does 30 damage to a Benched Pokémon.", name: "Spread" },
              // Missing `effect` — vanilla attack.
              { name: "Tackle" },
            ],
            category: "Pokemon",
            name: "Miraidon",
            regulationMark: "H",
          },
        },
        setDocs: {
          TEF: { liveCode: "TEF", name: "Temporal Forces", paddingWidth: 3 },
        },
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(
        repo.getCard({ collectorNumber: "121", setCode: "TEF" }),
      );

      expect(result.attacks).toEqual([
        { effect: "Does 30 damage to a Benched Pokémon.", name: "Spread" },
        { effect: "", name: "Tackle" },
      ]);
      expect(result.abilities).toEqual([
        { effect: "Draw a card.", name: "Handy Ability" },
        { effect: "", name: "Silent Ability" },
      ]);
    });

    it("resolves a shared live code to the parent set, not its companion", async () => {
      const db = buildMockDb({
        cardDocs: { "30th-001": { category: "Pokemon", localId: "001", name: "Exeggcute", setId: "30th" } },
        setQueryResults: [
          { docId: "30th-c", liveCode: "30C", name: "Classic", paddingWidth: 3, tcgdexId: "30th-c" },
          { docId: "30th", liveCode: "30C", name: "30th", paddingWidth: 3, tcgdexId: "30th" },
        ],
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(repo.getCard({ collectorNumber: "1", setCode: "30C" }));

      expect(result.name).toBe("Exeggcute");
    });

    it("fails with AmbiguousLiveCodeError when unrelated sets share a live code", async () => {
      const db = buildMockDb({
        setQueryResults: [
          { docId: "sv08", liveCode: "SSP", name: "A", paddingWidth: 3, tcgdexId: "sv08" },
          { docId: "sv09", liveCode: "SSP", name: "B", paddingWidth: 3, tcgdexId: "sv09" },
        ],
      });

      const repo = makeCardRepository(db);
      const exit = await Effect.runPromiseExit(repo.getCard({ collectorNumber: "1", setCode: "SSP" }));

      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") {
        expect(JSON.stringify(exit.cause)).toContain("AmbiguousLiveCodeError");
      }
    });

    it("fails with CardNotFoundError when card doc missing", async () => {
      const db = buildMockDb({
        setDocs: {
          SSP: { liveCode: "SSP", name: "Surging Sparks", paddingWidth: 3 },
        },
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromiseExit(
        repo.getCard({ collectorNumber: "999", setCode: "SSP" }),
      );

      expect(result._tag).toBe("Failure");
    });

    it("resolves a non-numeric (promo) collector number to its docId", async () => {
      const db = buildMockDb({
        cardDocs: {
          "svp-TG017": { category: "Pokemon", name: "Gengar ex", regulationMark: "H" },
        },
        setDocs: {
          svp: { liveCode: "SVP", name: "Scarlet & Violet Black Star Promos", paddingWidth: 3, tcgdexId: "svp" },
        },
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(
        repo.getCard({ collectorNumber: "TG017", setCode: "SVP" }),
      );

      expect(result.name).toBe("Gengar ex");
      expect(result.ref).toEqual({ collectorNumber: "TG017", setCode: "SVP" });
    });

    it("defaults padding to 3 when set has no paddingWidth", async () => {
      const db = buildMockDb({
        cardDocs: {
          "MEW-001": { category: "Pokemon", name: "Mew", regulationMark: "G" },
        },
        setDocs: {
          MEW: { liveCode: "MEW", name: "151" },
        },
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(
        repo.getCard({ collectorNumber: "1", setCode: "MEW" }),
      );

      expect(result.name).toBe("Mew");
    });

    it("projects extended fields (evolveFrom, weaknesses, suffix, dexId)", async () => {
      const db = buildMockDb({
        cardDocs: {
          "ASC-274": {
            category: "Pokemon",
            dexId: [160],
            evolveFrom: "Croconaw",
            name: "Mega Feraligatr ex",
            regulationMark: "J",
            suffix: "ex",
            weaknesses: [{ type: "Lightning", value: "×2" }],
          },
        },
        setDocs: {
          ASC: { liveCode: "ASC", name: "Ascended Heroes", paddingWidth: 3 },
        },
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(
        repo.getCard({ collectorNumber: "274", setCode: "ASC" }),
      );

      expect(result.evolveFrom).toBe("Croconaw");
      expect(result.suffix).toBe("ex");
      expect(result.dexId).toEqual([160]);
      expect(result.weaknesses).toEqual([{ type: "Lightning", value: "×2" }]);
    });

    it("projects trainerType and energyType and leaves extended fields undefined when absent", async () => {
      const db = buildMockDb({
        cardDocs: {
          "SSP-076": { category: "Pokemon", name: "Charizard ex" },
          "SV9-146": { category: "Trainer", name: "Brock's Scouting", trainerType: "Supporter" },
          "TEF-162": { category: "Energy", energyType: "Special", name: "Neo Upper Energy" },
        },
        setDocs: {
          SSP: { liveCode: "SSP", name: "Surging Sparks", paddingWidth: 3 },
          SV9: { liveCode: "SV9", name: "Journey Together", paddingWidth: 3 },
          TEF: { liveCode: "TEF", name: "Temporal Forces", paddingWidth: 3 },
        },
      });

      const repo = makeCardRepository(db);

      const trainer = await Effect.runPromise(repo.getCard({ collectorNumber: "146", setCode: "SV9" }));
      expect(trainer.trainerType).toBe("Supporter");

      const energy = await Effect.runPromise(repo.getCard({ collectorNumber: "162", setCode: "TEF" }));
      expect(energy.energyType).toBe("Special");

      const pokemon = await Effect.runPromise(repo.getCard({ collectorNumber: "76", setCode: "SSP" }));
      expect(pokemon.evolveFrom).toBeUndefined();
      expect(pokemon.suffix).toBeUndefined();
      expect(pokemon.weaknesses).toEqual([]);
    });
  });

  describe("getAllStandardCardNames", () => {
    it("returns distinct standard-legal card names, sorted", async () => {
      const db = buildMockDb({
        queryResults: [
          { docId: "SSP-076", name: "Latias ex", regulationMark: "H" },
          { docId: "TEF-029", name: "Latias ex", regulationMark: "G" }, // reprint — deduped
          { docId: "SFA-057", name: "Munkidori", regulationMark: "H" },
          { docId: "TWM-121", name: "Fezandipiti ex", regulationMark: "H" },
        ],
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(repo.getAllStandardCardNames());

      expect([...result]).toEqual(["Fezandipiti ex", "Latias ex", "Munkidori"]);
    });

    it("returns empty array when no matches", async () => {
      const db = buildMockDb({ queryResults: [] });
      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(repo.getAllStandardCardNames());
      expect(result).toEqual([]);
    });

    it("filters via regulationMark >= G on the Firestore query", async () => {
      const db = buildMockDb({ queryResults: [] });
      const collection = vi.spyOn(db, "collection");
      const repo = makeCardRepository(db);
      await Effect.runPromise(repo.getAllStandardCardNames());
      expect(collection).toHaveBeenCalledWith("cards");
      const call = collection.mock.results[0]?.value as { where: ReturnType<typeof vi.fn> };
      expect(call.where).toHaveBeenCalledWith("regulationMark", ">=", "H");
    });
  });

  describe("getCardsByName", () => {
    it("returns all matching cards", async () => {
      const db = buildMockDb({
        queryResults: [
          { category: "Pokemon", docId: "sv08-076", liveCode: "SSP", localId: "076", name: "Latias ex", regulationMark: "H", setId: "sv08", setName: "Surging Sparks" },
          { category: "Pokemon", docId: "sv05-029", liveCode: "TEF", localId: "029", name: "Latias ex", regulationMark: "G", setId: "sv05", setName: "Temporal Forces" },
        ],
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(repo.getCardsByName("Latias ex"));

      expect(result).toHaveLength(2);
      expect(result[0]?.ref.setCode).toBe("SSP");
      expect(result[1]?.ref.setCode).toBe("TEF");
    });

    it("returns empty array when no matches", async () => {
      const db = buildMockDb({ queryResults: [] });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(repo.getCardsByName("Nonexistent"));

      expect(result).toEqual([]);
    });

    it("keeps non-numeric (promo) localIds intact instead of coercing to 0", async () => {
      const db = buildMockDb({
        queryResults: [
          {
            category: "Pokemon",
            docId: "svp-TG017",
            liveCode: "SVP",
            localId: "TG017",
            name: "Gengar ex",
            regulationMark: "H",
            setId: "svp",
            setName: "Scarlet & Violet Black Star Promos",
          },
        ],
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(repo.getCardsByName("Gengar ex"));

      expect(result[0]?.ref).toEqual({ collectorNumber: "TG017", setCode: "SVP" });
    });

    it("returns unpadded numeric collector numbers so refs match URL params", async () => {
      const db = buildMockDb({
        queryResults: [
          { category: "Pokemon", docId: "sv08-076", liveCode: "SSP", localId: "076", name: "Latias ex", regulationMark: "H" },
        ],
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(repo.getCardsByName("Latias ex"));

      expect(result[0]?.ref).toEqual({ collectorNumber: "76", setCode: "SSP" });
    });

    it("projects attacks and abilities on getCardsByName results", async () => {
      const db = buildMockDb({
        queryResults: [
          {
            abilities: [{ effect: "Do a thing.", name: "AbilityX" }],
            attacks: [{ effect: "Effect text.", name: "Boom" }],
            category: "Pokemon",
            docId: "TEF-121",
            name: "Miraidon",
            regulationMark: "H",
          },
        ],
      });

      const repo = makeCardRepository(db);
      const [card] = await Effect.runPromise(repo.getCardsByName("Miraidon"));

      expect(card?.attacks).toEqual([{ effect: "Effect text.", name: "Boom" }]);
      expect(card?.abilities).toEqual([{ effect: "Do a thing.", name: "AbilityX" }]);
    });
  });

  describe("getStandardPrintsByName", () => {
    it("returns only Standard-legal prints (reg H+) of the named card", async () => {
      const db = buildMockDb({
        queryResults: [
          {
            attacks: [{ effect: "spread damage", name: "Bench Blast" }],
            category: "Pokemon",
            docId: "TEF-121",
            name: "Miraidon",
            regulationMark: "H",
          },
        ],
      });

      const repo = makeCardRepository(db);
      const prints = await Effect.runPromise(repo.getStandardPrintsByName("Miraidon"));

      expect(prints).toHaveLength(1);
      expect(prints[0]?.regulationMark).toBe("H");
      expect(prints[0]?.legality.standard).toBe(true);
      expect(prints[0]?.attacks).toEqual([{ effect: "spread damage", name: "Bench Blast" }]);
    });

    it("filters rotated regs client-side (client-side reg >= H)", async () => {
      const db = buildMockDb({
        queryResults: [
          {
            attacks: [{ effect: "old", name: "OldAtk" }],
            category: "Pokemon",
            docId: "TWM-082",
            name: "Alakazam",
            regulationMark: "H",
          },
          {
            attacks: [{ effect: "rotated", name: "RotAtk" }],
            category: "Pokemon",
            docId: "CRZ-064",
            name: "Alakazam",
            regulationMark: "F",
          },
        ],
      });
      const repo = makeCardRepository(db);
      const prints = await Effect.runPromise(repo.getStandardPrintsByName("Alakazam"));
      expect(prints).toHaveLength(1);
      expect(prints[0]?.regulationMark).toBe("H");
    });

    it("keeps non-numeric (promo) localIds intact instead of coercing to 0", async () => {
      const db = buildMockDb({
        queryResults: [
          {
            category: "Pokemon",
            docId: "svp-TG017",
            liveCode: "SVP",
            localId: "TG017",
            name: "Gengar ex",
            regulationMark: "H",
          },
        ],
      });

      const repo = makeCardRepository(db);
      const prints = await Effect.runPromise(repo.getStandardPrintsByName("Gengar ex"));

      expect(prints[0]?.ref).toEqual({ collectorNumber: "TG017", setCode: "SVP" });
    });

    it("returns unpadded numeric collector numbers so refs match URL params", async () => {
      const db = buildMockDb({
        queryResults: [
          { category: "Pokemon", docId: "sv08-076", liveCode: "SSP", localId: "076", name: "Latias ex", regulationMark: "H" },
        ],
      });

      const repo = makeCardRepository(db);
      const prints = await Effect.runPromise(repo.getStandardPrintsByName("Latias ex"));

      expect(prints[0]?.ref).toEqual({ collectorNumber: "76", setCode: "SSP" });
    });
  });

  describe("getAllSets", () => {
    it("returns all sets from Firestore", async () => {
      const db = buildMockDb({
        setDocs: {
          SSP: { liveCode: "SSP", name: "Surging Sparks", releaseDate: "2024-11-08", tcgdexId: "sv08" },
          TEF: { liveCode: "TEF", name: "Temporal Forces", releaseDate: "2024-03-22", tcgdexId: "sv05" },
        },
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(repo.getAllSets());

      expect(result).toHaveLength(2);
      expect(result[0]?.liveCode).toBe("SSP");
      expect(result[1]?.liveCode).toBe("TEF");
    });
  });

  describe("getSetByLiveCode", () => {
    it("resolves a set", async () => {
      const db = buildMockDb({
        setDocs: {
          SSP: { liveCode: "SSP", name: "Surging Sparks", releaseDate: "2024-11-08", tcgdexId: "sv08" },
        },
      });

      const repo = makeCardRepository(db);
      const result = await Effect.runPromise(repo.getSetByLiveCode("SSP"));

      expect(result.name).toBe("Surging Sparks");
      expect(result.tcgdexId).toBe("sv08");
    });

    it("fails with SetNotFoundError when set missing", async () => {
      const db = buildMockDb({});

      const repo = makeCardRepository(db);
      const result = await Effect.runPromiseExit(repo.getSetByLiveCode("NOPE"));

      expect(result._tag).toBe("Failure");
    });
  });

  describe("failure surfacing (strict: no silent recovery)", () => {
    function buildFailingDb(operation: "collection.get" | "doc.get" | "where.get"): FirebaseFirestore.Firestore {
      const boom = new Error("Firestore infra failure");
      const where = () => ({
        get: vi.fn().mockRejectedValue(boom),
      });
      const doc = () => ({
        get: operation === "doc.get"
          ? vi.fn().mockRejectedValue(boom)
          : vi.fn().mockResolvedValue({ data: () => undefined, exists: false, id: "x" }),
      });
      return {
        collection: vi.fn().mockImplementation(() => ({
          doc,
          get: operation === "collection.get"
            ? vi.fn().mockRejectedValue(boom)
            : vi.fn().mockResolvedValue({ docs: [], empty: true }),
          where: operation === "where.get" ? where : vi.fn().mockReturnValue({ get: vi.fn().mockResolvedValue({ docs: [], empty: true }) }),
        })),
      } as unknown as FirebaseFirestore.Firestore;
    }

    it("getAllSets fails with RepositoryError on infra failure (no silent empty)", async () => {
      const repo = makeCardRepository(buildFailingDb("collection.get"));
      const exit = await Effect.runPromiseExit(repo.getAllSets());

      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") {
        const err = (exit.cause as any)?.error ?? (exit.cause as any)?.failure;
        expect(err?._tag).toBe("RepositoryError");
        expect(err?.operation).toBe("getAllSets");
      }
    });

    it("getAllStandardCardNames fails with RepositoryError on infra failure", async () => {
      const repo = makeCardRepository(buildFailingDb("where.get"));
      const exit = await Effect.runPromiseExit(repo.getAllStandardCardNames());

      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") {
        const err = (exit.cause as any)?.error ?? (exit.cause as any)?.failure;
        expect(err?._tag).toBe("RepositoryError");
        expect(err?.operation).toBe("getAllStandardCardNames");
      }
    });

    it("getCardsByName fails with RepositoryError on infra failure", async () => {
      const repo = makeCardRepository(buildFailingDb("where.get"));
      const exit = await Effect.runPromiseExit(repo.getCardsByName("Latias ex"));

      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") {
        const err = (exit.cause as any)?.error ?? (exit.cause as any)?.failure;
        expect(err?._tag).toBe("RepositoryError");
        expect(err?.operation).toBe("getCardsByName");
      }
    });

    it("getCard fails with RepositoryError (not CardNotFoundError) on infra failure", async () => {
      const repo = makeCardRepository(buildFailingDb("where.get"));
      const exit = await Effect.runPromiseExit(
        repo.getCard({ collectorNumber: "76", setCode: "SSP" }),
      );

      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") {
        const err = (exit.cause as any)?.error ?? (exit.cause as any)?.failure;
        expect(err?._tag).toBe("RepositoryError");
      }
    });

    it("getSetByLiveCode fails with RepositoryError on infra failure", async () => {
      const repo = makeCardRepository(buildFailingDb("where.get"));
      const exit = await Effect.runPromiseExit(repo.getSetByLiveCode("SSP"));

      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") {
        const err = (exit.cause as any)?.error ?? (exit.cause as any)?.failure;
        expect(err?._tag).toBe("RepositoryError");
        expect(err?.operation).toBe("getSetByLiveCode");
      }
    });
  });
});
