import type { Decklist } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { decklistsEqual } from "../decklist/equality.js";
import {
  addPrinting,
  copyCountForName,
  deckReadiness,
  decrementPrinting,
  decrementPrintingAt,
  incrementPrinting,
  incrementPrintingAt,
  removePrinting,
  removePrintingAt,
  sectionForCategory,
} from "./decklist.js";

const empty: Decklist = { sections: [] };

const ultraBall = {
  addable: true,
  name: "Ultra Ball",
  ref: { collectorNumber: "264", setCode: "ASC" },
  sectionType: "Trainer" as const,
};

describe("sectionForCategory", () => {
  it("maps registry categories case-insensitively and rejects unknown values", () => {
    expect(sectionForCategory("Pokemon")).toBe("Pokémon");
    expect(sectionForCategory("pokemon")).toBe("Pokémon");
    expect(sectionForCategory("Pokémon")).toBe("Pokémon");
    expect(sectionForCategory("Trainer")).toBe("Trainer");
    expect(sectionForCategory("Energy")).toBe("Energy");
    expect(sectionForCategory("Other")).toBeNull();
    expect(sectionForCategory(null)).toBeNull();
  });
});

describe("addPrinting / increment / decrement", () => {
  it("adds a new printing into its section and increments the same printing", () => {
    const first = addPrinting(empty, ultraBall);
    expect(first.outcome).toBe("added");
    expect(first.decklist.sections).toEqual([
      { entries: [{ count: 1, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } }], type: "Trainer" },
    ]);
    const second = addPrinting(first.decklist, ultraBall);
    expect(second.outcome).toBe("incremented");
    expect(second.decklist.sections[0]?.entries[0]?.count).toBe(2);
  });

  it("matches padded saved refs canonically and preserves the stored ref", () => {
    const saved: Decklist = {
      sections: [
        {
          entries: [{ count: 1, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } }],
          type: "Pokémon",
        },
      ],
    };
    const result = addPrinting(saved, {
      addable: true,
      name: "Slowking",
      ref: { collectorNumber: "58", setCode: "SCR" },
      sectionType: "Pokémon",
    });
    expect(result.outcome).toBe("incremented");
    expect(result.decklist.sections).toHaveLength(1);
    expect(result.decklist.sections[0]?.entries).toEqual([
      { count: 2, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } },
    ]);
  });

  it("caps at four copies across printings, including an existing printing at four", () => {
    let decklist = empty;
    decklist = addPrinting(decklist, ultraBall).decklist;
    decklist = incrementPrinting(decklist, "ASC:264").decklist;
    decklist = incrementPrinting(decklist, "ASC:264").decklist;
    decklist = incrementPrinting(decklist, "ASC:264").decklist;
    expect(copyCountForName(decklist, "Ultra Ball")).toBe(4);

    expect(addPrinting(decklist, ultraBall)).toEqual({ decklist, outcome: "copy-limit" });
    expect(incrementPrinting(decklist, "ASC:264")).toEqual({ decklist, outcome: "copy-limit" });

    const otherPrint = { ...ultraBall, ref: { collectorNumber: "196", setCode: "SVI" } };
    expect(addPrinting(decklist, otherPrint)).toEqual({ decklist, outcome: "copy-limit" });
  });

  it("rejects increments from an over-limit pasted list but keeps it loadable", () => {
    const decklist: Decklist = {
      sections: [
        {
          entries: [{ count: 5, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } }],
          type: "Trainer",
        },
      ],
    };
    expect(addPrinting(decklist, ultraBall)).toEqual({ decklist, outcome: "copy-limit" });
    expect(incrementPrinting(decklist, "ASC:264")).toEqual({ decklist, outcome: "copy-limit" });
    expect(deckReadiness(decklist).copyViolations).toEqual([{ count: 5, limit: 4, name: "Ultra Ball" }]);
  });

  it("allows basic Energy beyond four and rejects unaddable inputs", () => {
    const grass = {
      addable: true,
      name: "Grass Energy",
      ref: { collectorNumber: "9", setCode: "SVE" },
      sectionType: "Energy" as const,
    };
    let decklist = empty;
    for (let i = 0; i < 5; i += 1) {
      decklist = addPrinting(decklist, grass).decklist;
    }
    expect(copyCountForName(decklist, "Grass Energy")).toBe(5);
    expect(addPrinting(empty, { ...grass, addable: false, reason: "unsupported-collector-number" as const }).outcome).toBe(
      "unaddable",
    );
    expect(addPrinting(empty, { ...grass, ref: null }).outcome).toBe("unaddable");
    expect(addPrinting(empty, { ...grass, sectionType: null }).outcome).toBe("unaddable");
    expect(incrementPrinting(empty, "SVE:9")).toEqual({ decklist: empty, outcome: "not-found" });
  });

  it("indexed row helpers target duplicate canonical printings and prune on decrement", () => {
    const decklist: Decklist = {
      sections: [
        { entries: [], type: "Trainer" },
        {
          entries: [
            { count: 2, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } },
            { count: 2, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
            { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
          ],
          type: "Pokémon",
        },
      ],
    };
    const dec = decrementPrintingAt(decklist, { entryIndex: 1, sectionIndex: 1 });
    expect(dec.sections).toHaveLength(1);
    expect(dec.sections[0]?.entries).toEqual([
      { count: 2, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } },
      { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
      { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
    ]);
    const incDecklist: Decklist = {
      sections: [
        { entries: [], type: "Trainer" },
        {
          entries: [
            { count: 1, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } },
            { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
            { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
          ],
          type: "Pokémon",
        },
      ],
    };
    const inc = incrementPrintingAt(incDecklist, { entryIndex: 2, sectionIndex: 1 });
    expect(inc.outcome).toBe("incremented");
    expect(inc.decklist.sections[1]?.entries[2]?.count).toBe(2);
    expect(inc.decklist.sections[1]?.entries[0]?.count).toBe(1);
    expect(inc.decklist.sections[1]?.entries[1]?.count).toBe(1);
    const energy: Decklist = {
      sections: [
        { entries: [{ count: 5, name: "Grass Energy", ref: { collectorNumber: "9", setCode: "SVE" } }], type: "Energy" },
      ],
    };
    expect(incrementPrintingAt(energy, { entryIndex: 0, sectionIndex: 0 }).decklist.sections[0]?.entries[0]?.count).toBe(6);
    const singleRow: Decklist = {
      sections: [{ entries: [{ count: 1, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } }], type: "Trainer" }],
    };
    expect(removePrintingAt(singleRow, { entryIndex: 0, sectionIndex: 0 })).toEqual({ sections: [] });
    const removed = removePrintingAt(decklist, { entryIndex: 2, sectionIndex: 1 });
    expect(removed.sections[0]?.entries).toEqual([
      { count: 2, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } },
      { count: 2, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
    ]);
    const atLimit: Decklist = {
      sections: [
        {
          entries: [
            { count: 2, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } },
            { count: 2, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
          ],
          type: "Pokémon",
        },
      ],
    };
    expect(incrementPrintingAt(atLimit, { entryIndex: 1, sectionIndex: 0 }).outcome).toBe("copy-limit");
    const onlyOne: Decklist = {
      sections: [
        { entries: [{ count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } }], type: "Pokémon" },
      ],
    };
    expect(decrementPrintingAt(onlyOne, { entryIndex: 0, sectionIndex: 0 })).toEqual({ sections: [] });
  });

  it("counts copy limits and readiness case-insensitively across name casing", () => {
    const decklist: Decklist = {
      sections: [
        {
          entries: [
            { count: 2, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } },
            { count: 2, name: "ultra ball", ref: { collectorNumber: "196", setCode: "SVI" } },
          ],
          type: "Trainer",
        },
      ],
    };
    expect(copyCountForName(decklist, "ULTRA BALL")).toBe(4);
    expect(addPrinting(decklist, { ...ultraBall, name: "Ultra BALL" })).toEqual({ decklist, outcome: "copy-limit" });
    const over: Decklist = {
      sections: [
        {
          entries: [
            { count: 3, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } },
            { count: 2, name: "ULTRA BALL", ref: { collectorNumber: "196", setCode: "SVI" } },
          ],
          type: "Trainer",
        },
      ],
    };
    expect(deckReadiness(over).copyViolations).toEqual([{ count: 5, limit: 4, name: "Ultra Ball" }]);
  });

  it("decrement and remove drop emptied sections so add-then-remove is clean", () => {
    const added = addPrinting(empty, ultraBall).decklist;
    expect(decrementPrinting(added, "ASC:264")).toEqual({ sections: [] });
    expect(decklistsEqual(decrementPrinting(added, "ASC:264"), empty)).toBe(true);
    expect(removePrinting(added, "ASC:264")).toEqual({ sections: [] });
    expect(decrementPrinting(empty, "ASC:264")).toEqual(empty);
  });
});

describe("deckReadiness", () => {
  it("is ready at 60 cards with over-four basic Energy exempt and no violations", () => {
    const decklist: Decklist = {
      sections: [
        { entries: [{ count: 10, name: "Grass Energy", ref: { collectorNumber: "9", setCode: "SVE" } }], type: "Energy" },
        { entries: [{ count: 4, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } }], type: "Trainer" },
        {
          entries: [
            { count: 4, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
            { count: 4, name: "Pidgeot", ref: { collectorNumber: "1", setCode: "SCR" } },
            { count: 4, name: "Charizard", ref: { collectorNumber: "2", setCode: "SCR" } },
            { count: 4, name: "Dragapult", ref: { collectorNumber: "3", setCode: "SCR" } },
            { count: 4, name: "Dusknoir", ref: { collectorNumber: "4", setCode: "SCR" } },
            { count: 4, name: "Fezandipiti", ref: { collectorNumber: "5", setCode: "SCR" } },
            { count: 4, name: "Lumineon", ref: { collectorNumber: "6", setCode: "SCR" } },
            { count: 4, name: "Mew", ref: { collectorNumber: "7", setCode: "SCR" } },
            { count: 4, name: "Squawkabilly", ref: { collectorNumber: "8", setCode: "SCR" } },
            { count: 4, name: "Flutter Mane", ref: { collectorNumber: "9", setCode: "SCR" } },
            { count: 4, name: "Iron Hands", ref: { collectorNumber: "10", setCode: "SCR" } },
            { count: 2, name: "Radiant Greninja", ref: { collectorNumber: "11", setCode: "SCR" } },
          ],
          type: "Pokémon",
        },
      ],
    };
    const readiness = deckReadiness(decklist);
    expect(readiness.total).toBe(60);
    expect(readiness.copyViolations).toEqual([]);
    expect(readiness.isReady).toBe(true);
  });

  it("reports totals, sections, violations, readiness, and the Deck Check note", () => {
    const decklist: Decklist = {
      sections: [
        { entries: [{ count: 2, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } }], type: "Pokémon" },
        { entries: [{ count: 5, name: "Grass Energy", ref: { collectorNumber: "9", setCode: "SVE" } }], type: "Energy" },
      ],
    };
    expect(deckReadiness(decklist)).toEqual({
      copyViolations: [],
      isReady: false,
      legality: {
        href: "/toolbelt/deck-check",
        message: "Deck Check verifies full card legality and Basic Pokémon rules.",
        status: "deferred-to-deck-check",
      },
      sectionCounts: { Energy: 5, Pokémon: 2, Trainer: 0 },
      total: 7,
    });
  });
});
