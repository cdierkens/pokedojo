import type { Decklist } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { parseDecklist } from "./parser.js";
import { serializeDecklist, toDecklist } from "./serialize.js";

const DECKLIST: Decklist = {
  sections: [
    {
      entries: [
        { count: 4, name: "N's Zorua", ref: { collectorNumber: "97", setCode: "JTG" } },
      ],
      type: "Pokémon",
    },
    {
      entries: [
        { count: 4, name: "Buddy-Buddy Poffin", ref: { collectorNumber: "144", setCode: "TEF" } },
      ],
      type: "Trainer",
    },
    {
      entries: [
        { count: 8, name: "Darkness Energy", ref: { collectorNumber: "7", setCode: "MEE" } },
      ],
      type: "Energy",
    },
  ],
};

const TEXT = [
  "Pokémon: 4",
  "4 N's Zorua JTG 97",
  "",
  "Trainer: 4",
  "4 Buddy-Buddy Poffin TEF 144",
  "",
  "Energy: 8",
  "8 Darkness Energy MEE 7",
  "",
  "Total Cards: 16",
].join("\n");

describe("serializeDecklist", () => {
  it("emits TCG Live export text with canonical section order", () => {
    expect(serializeDecklist(DECKLIST)).toBe(TEXT);
  });

  it("returns an empty string for an empty decklist", () => {
    expect(serializeDecklist({ sections: [] })).toBe("");
  });

  it("round-trips through parseDecklist", () => {
    expect(serializeDecklist(toDecklist(parseDecklist(TEXT)))).toBe(TEXT);
  });

  it("round-trips a 30C entry with zero errors", () => {
    const withNewSet: Decklist = {
      sections: [
        {
          entries: [
            { count: 4, name: "Exeggcute", ref: { collectorNumber: "1", setCode: "30C" } },
          ],
          type: "Pokémon",
        },
      ],
    };
    const parsed = parseDecklist(serializeDecklist(withNewSet));

    expect(parsed.errors).toEqual([]);
    expect(toDecklist(parsed)).toEqual(withNewSet);
  });

  it("merges duplicate sections of the same type instead of dropping them", () => {
    const duplicatePokemon: Decklist = {
      sections: [
        {
          entries: [
            { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
          ],
          type: "Pokémon",
        },
        {
          entries: [
            { count: 2, name: "Pikachu", ref: { collectorNumber: "1", setCode: "SVE" } },
          ],
          type: "Pokémon",
        },
      ],
    };
    expect(serializeDecklist(duplicatePokemon)).toBe(
      ["Pokémon: 3", "1 Slowking SCR 58", "2 Pikachu SVE 1", "", "Total Cards: 3"].join("\n"),
    );
  });
});

describe("toDecklist", () => {
  it("drops parser diagnostics and preserves entries", () => {
    expect(toDecklist(parseDecklist(TEXT))).toEqual(DECKLIST);
  });
});