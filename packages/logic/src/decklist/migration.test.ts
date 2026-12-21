import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { DeckVersionMigrationError, migrateDeckVersion } from "./migration.js";

const MODERN = {
  changeNote: "initial import",
  createdAt: 1_700_000_000_000,
  deckId: "deck-1",
  decklist: {
    sections: [
      {
        entries: [
          { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
        ],
        type: "Pokémon",
      },
    ],
  },
  id: "version-1",
};

describe("migrateDeckVersion", () => {
  it("passes a modern version through unchanged", async () => {
    const result = await Effect.runPromise(migrateDeckVersion(MODERN));
    expect(result).toEqual(MODERN);
  });

  it("migrates a legacy text-only version to a structured decklist", async () => {
    const result = await Effect.runPromise(
      migrateDeckVersion({
        changeNote: "initial import",
        createdAt: 1_700_000_000_000,
        deckId: "deck-1",
        decklistText: "Pokémon: 1\n1 Slowking SCR 58\n",
        id: "version-1",
      }),
    );
    expect(result).toEqual(MODERN);
  });

  it("preserves a 30C entry from legacy decklistText", async () => {
    const result = await Effect.runPromise(
      migrateDeckVersion({
        changeNote: "initial import",
        createdAt: 1_700_000_000_000,
        deckId: "deck-1",
        decklistText: "Pokémon: 4\n4 Exeggcute 30C 1",
        id: "version-1",
      }),
    );

    expect(result.decklist.sections).toEqual([
      {
        entries: [{ count: 4, name: "Exeggcute", ref: { collectorNumber: "1", setCode: "30C" } }],
        type: "Pokémon",
      },
    ]);
  });

  it("fails with the offending line for malformed legacy decklistText", async () => {
    const result = await Effect.runPromise(
      Effect.either(
        migrateDeckVersion({
          changeNote: "initial import",
          createdAt: 1_700_000_000_000,
          deckId: "deck-1",
          decklistText: "Pokémon: 2\n2 Boss's Orders PAL",
          id: "version-1",
        }),
      ),
    );

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left).toBeInstanceOf(DeckVersionMigrationError);
      expect(result.left.message).toContain("Line 2");
      expect(result.left.message).toContain("2 Boss's Orders PAL");
    }
  });

  it("fails when neither decklist nor decklistText is present", async () => {
    const result = await Effect.runPromise(
      Effect.either(migrateDeckVersion({ createdAt: 1, id: "version-1" })),
    );
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left).toBeInstanceOf(DeckVersionMigrationError);
    }
  });

  it("fails with a cause when decklist is present but malformed", async () => {
    const result = await Effect.runPromise(
      Effect.either(migrateDeckVersion({ ...MODERN, decklist: { sections: "nope" } })),
    );
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left).toBeInstanceOf(DeckVersionMigrationError);
      expect(result.left.cause).toBeDefined();
    }
  });

  it("fails for non-object input", async () => {
    const result = await Effect.runPromise(Effect.either(migrateDeckVersion(null)));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left).toBeInstanceOf(DeckVersionMigrationError);
    }
  });
});
