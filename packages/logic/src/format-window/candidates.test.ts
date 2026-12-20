import type { Decklist } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { formatCandidates } from "./candidates.js";

const decklist = (): Decklist => ({
  sections: [
    {
      entries: [{ count: 4, name: "Scyther", ref: { collectorNumber: "1", setCode: "TEF" } }],
      type: "Pokémon",
    },
  ],
});

describe("formatCandidates", () => {
  it("returns storable candidates with the newest base first", () => {
    const candidates = formatCandidates(decklist());

    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.length).toBeLessThan(30);
    expect(candidates[0]).toBe("TEF-30C");
    expect(candidates.every((label) => /^[A-Z0-9]{2,3}-[A-Z0-9]+$/u.test(label))).toBe(true);
  });

  it("returns 30C-first candidates for a decklist containing a 30C card", () => {
    const candidates = formatCandidates({
      sections: [
        {
          entries: [{ count: 4, name: "Exeggcute", ref: { collectorNumber: "1", setCode: "30C" } }],
          type: "Pokémon",
        },
      ],
    });

    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates[0]).toBe("30C-30C");
  });

  it("returns an empty list for an empty decklist", () => {
    expect(formatCandidates({ sections: [] })).toEqual([]);
  });

  it("returns an empty list when a ref is not in the catalog", () => {
    const unknown: Decklist = {
      sections: [
        {
          entries: [{ count: 1, name: "Mystery", ref: { collectorNumber: "1", setCode: "ZZZ" } }],
          type: "Pokémon",
        },
      ],
    };
    expect(formatCandidates(unknown)).toEqual([]);
  });
});
