import type { Deck } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { resolveLineage } from "./lineage.js";

const baseDeck: Deck = {
  archetype: null,
  createdAt: 1,
  currentVersionId: "version-root",
  format: "TEF-30C",
  id: "root",
  name: "Root",
  notes: "",
  parentDeckId: null,
  ruleset: { id: "standard", label: "Standard" },
  updatedAt: 1,
};

const decks: readonly Deck[] = [
  baseDeck,
  { ...baseDeck, currentVersionId: "version-a", id: "a", name: "A", parentDeckId: "root" },
  { ...baseDeck, currentVersionId: "version-b", id: "b", name: "B", parentDeckId: "a" },
  { ...baseDeck, currentVersionId: "version-c", id: "c", name: "C", parentDeckId: "root" },
  { ...baseDeck, currentVersionId: "version-out", id: "out", name: "Outside", parentDeckId: null },
];

describe("resolveLineage", () => {
  it("returns the target deck, ancestors, and descendants", () => {
    const lineage = resolveLineage("a", decks);
    expect(lineage.deck?.id).toBe("a");
    expect(lineage.ancestors.map((deck) => deck.id)).toEqual(["root"]);
    expect(lineage.descendants.map((deck) => deck.id)).toEqual(["b"]);
    expect(lineage.decks.map((deck) => deck.id)).toEqual(["root", "a", "b"]);
  });

  it("includes all descendants when resolving from the root", () => {
    const lineage = resolveLineage("root", decks);
    expect(lineage.ancestors).toEqual([]);
    expect(lineage.descendants.map((deck) => deck.id)).toEqual(["a", "b", "c"]);
    expect(lineage.decks.map((deck) => deck.id)).toEqual(["root", "a", "b", "c"]);
  });

  it("returns empty results when the deck id is unknown", () => {
    expect(resolveLineage("missing", decks)).toEqual({
      ancestors: [],
      deck: null,
      decks: [],
      descendants: [],
    });
  });

  it("stops at cycles without duplicating decks", () => {
    const cycleDecks: readonly Deck[] = [
      { ...baseDeck, id: "one", parentDeckId: "three" },
      { ...baseDeck, id: "two", parentDeckId: "one" },
      { ...baseDeck, id: "three", parentDeckId: "two" },
    ];
    const lineage = resolveLineage("one", cycleDecks);
    expect(lineage.decks.map((deck) => deck.id)).toEqual(["three", "two", "one"]);
  });
});
