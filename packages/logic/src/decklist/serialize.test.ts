import type { Decklist } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { parseDecklist } from "./parser.js";
import { serializeDecklist, toDecklist } from "./serialize.js";

const DECKLIST: Decklist = {
  sections: [
    {
      entries: [
        { count: 4, name: "N's Zorua", ref: { collectorNumber: 97, setCode: "JTG" } },
      ],
      type: "Pokémon",
    },
    {
      entries: [
        { count: 4, name: "Buddy-Buddy Poffin", ref: { collectorNumber: 144, setCode: "TEF" } },
      ],
      type: "Trainer",
    },
    {
      entries: [
        { count: 8, name: "Darkness Energy", ref: { collectorNumber: 7, setCode: "MEE" } },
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
});

describe("toDecklist", () => {
  it("drops parser diagnostics and preserves entries", () => {
    expect(toDecklist(parseDecklist(TEXT))).toEqual(DECKLIST);
  });
});