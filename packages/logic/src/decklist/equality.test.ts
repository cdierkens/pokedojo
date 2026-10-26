import type { Decklist } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { decklistsEqual } from "./equality.js";

const entry = (count: number, name: string, setCode: string, collectorNumber: string) => ({
  count,
  name,
  ref: { collectorNumber, setCode },
});

const LEFT: Decklist = {
  sections: [
    {
      entries: [entry(4, "Scyther", "TEF", "1"), entry(2, "Ultra Ball", "SVI", "196")],
      type: "Pokémon",
    },
    {
      entries: [entry(8, "Basic Grass Energy", "SVE", "9")],
      type: "Energy",
    },
  ],
};

describe("decklistsEqual", () => {
  it("ignores section and entry order", () => {
    const reordered: Decklist = {
      sections: [
        { entries: [entry(8, "Basic Grass Energy", "SVE", "9")], type: "Energy" },
        {
          entries: [entry(2, "Ultra Ball", "SVI", "196"), entry(4, "Scyther", "TEF", "1")],
          type: "Pokémon",
        },
      ],
    };

    expect(decklistsEqual(LEFT, reordered)).toBe(true);
  });

  it("merges duplicate sections before comparing", () => {
    const split: Decklist = {
      sections: [
        { entries: [entry(8, "Basic Grass Energy", "SVE", "9")], type: "Energy" },
        { entries: [entry(4, "Scyther", "TEF", "1")], type: "Pokémon" },
        { entries: [entry(2, "Ultra Ball", "SVI", "196")], type: "Pokémon" },
      ],
    };

    expect(decklistsEqual(LEFT, split)).toBe(true);
  });

  it("detects count, name, and reference changes", () => {
    const countChange: Decklist = {
      ...LEFT,
      sections: [
        { ...LEFT.sections[0], entries: [entry(3, "Scyther", "TEF", "1"), entry(2, "Ultra Ball", "SVI", "196")] },
        LEFT.sections[1],
      ],
    };
    const nameChange: Decklist = {
      ...LEFT,
      sections: [
        { ...LEFT.sections[0], entries: [entry(4, "Scizor", "TEF", "1"), entry(2, "Ultra Ball", "SVI", "196")] },
        LEFT.sections[1],
      ],
    };
    const refChange: Decklist = {
      ...LEFT,
      sections: [
        { ...LEFT.sections[0], entries: [entry(4, "Scyther", "TEF", "2"), entry(2, "Ultra Ball", "SVI", "196")] },
        LEFT.sections[1],
      ],
    };

    expect(decklistsEqual(LEFT, countChange)).toBe(false);
    expect(decklistsEqual(LEFT, nameChange)).toBe(false);
    expect(decklistsEqual(LEFT, refChange)).toBe(false);
  });

  it("treats two empty decklists as equal", () => {
    expect(decklistsEqual({ sections: [] }, { sections: [] })).toBe(true);
  });
});
