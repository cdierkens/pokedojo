import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { DecklistSchema } from "./decklist.js";

const DECKLIST = {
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

const decode = (u: unknown) =>
  Schema.decodeUnknownSync(DecklistSchema, { onExcessProperty: "ignore" })(u);

describe("DecklistSchema", () => {
  it("decodes a full decklist", () => {
    expect(decode(DECKLIST)).toEqual(DECKLIST);
  });

  it("decodes promo-style alphanumeric collector numbers", () => {
    const promo = {
      sections: [
        {
          entries: [
            { count: 1, name: "Greninja", ref: { collectorNumber: "TG21", setCode: "SWSH" } },
          ],
          type: "Pokémon",
        },
      ],
    };
    expect(decode(promo)).toEqual(promo);
  });

  it("rejects an entry with a non-numeric count", () => {
    const bad = {
      sections: [
        {
          entries: [{ count: "four", name: "X", ref: { collectorNumber: "1", setCode: "SSP" } }],
          type: "Pokémon",
        },
      ],
    };
    expect(() => decode(bad)).toThrow();
  });

  it("rejects an unknown section type", () => {
    const bad = { sections: [{ entries: [], type: "Pokemon" }] };
    expect(() => decode(bad)).toThrow();
  });

  it("ignores excess fields from the wire format", () => {
    const withExcess = {
      computedTotal: 16,
      sections: DECKLIST.sections.map((s) => ({
        ...s,
        declaredCount: s.entries.length,
      })),
    };
    expect(decode(withExcess)).toEqual(DECKLIST);
  });
});
