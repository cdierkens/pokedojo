import { describe, expect, it } from "vitest";

import { formatContextDocument } from "../format-context.js";
import { TCG_GLOSSARY } from "../tcg-glossary.js";

describe("formatContextDocument", () => {
  const mockDeckA = {
    cards: [
      {
        abilities: ["Dark Patch"],
        attacks: ["Jet Headbutt: 160"],
        cardId: "46",
        count: 3,
        hp: 330,
        name: "Charizard ex",
        retreatCost: 2,
        set: "sv03",
        types: ["Fire"],
        weakness: "Water",
      },
      {
        cardId: "15",
        count: 4,
        name: "Rare Candy",
        set: "sv01",
      },
    ],
    player: "Alice",
  };

  const mockDeckB = {
    cards: [
      {
        attacks: ["Phantom Dive: 200"],
        cardId: "89",
        count: 3,
        hp: 320,
        name: "Dragapult ex",
        retreatCost: 1,
        set: "sv05",
        types: ["Psychic"],
        weakness: "Dark",
      },
    ],
    player: "Bob",
  };

  it("includes the authoritative header", () => {
    const result = formatContextDocument({
      decklistA: mockDeckA,
      decklistB: mockDeckB,
      glossary: TCG_GLOSSARY,
    });

    expect(result).toContain("# Match Context");
    expect(result).toContain("MUST only reference cards");
    expect(result).toContain("Do NOT hallucinate");
  });

  it("includes both players' decklists with card details", () => {
    const result = formatContextDocument({
      decklistA: mockDeckA,
      decklistB: mockDeckB,
      glossary: TCG_GLOSSARY,
    });

    expect(result).toContain("### Alice's Decklist");
    expect(result).toContain("3x **Charizard ex** (sv03 46)");
    expect(result).toContain("HP 330");
    expect(result).toContain("Weak: Water");
    expect(result).toContain("Attacks: Jet Headbutt: 160");
    expect(result).toContain("Abilities: Dark Patch");

    expect(result).toContain("### Bob's Decklist");
    expect(result).toContain("3x **Dragapult ex** (sv05 89)");
  });

  it("includes trainer cards without stats", () => {
    const result = formatContextDocument({
      decklistA: mockDeckA,
      decklistB: mockDeckB,
      glossary: TCG_GLOSSARY,
    });

    expect(result).toContain("4x **Rare Candy** (sv01 15)");
    // Should NOT have stats brackets for trainers
    const rareCandyLine = result.split("\n").find((l) => l.includes("Rare Candy"));
    expect(rareCandyLine).not.toContain("[");
  });

  it("includes nicknames for cards in the match", () => {
    const result = formatContextDocument({
      decklistA: mockDeckA,
      decklistB: mockDeckB,
      glossary: TCG_GLOSSARY,
    });

    // Charizard ex and Dragapult ex and Rare Candy are in our nickname map
    expect(result).toContain("## Card Nicknames");
    expect(result).toContain("Charizard ex");
    expect(result).toContain("Zard");
  });

  it("includes the glossary section", () => {
    const result = formatContextDocument({
      decklistA: mockDeckA,
      decklistB: mockDeckB,
      glossary: TCG_GLOSSARY,
    });

    expect(result).toContain("## TCG Glossary");
    expect(result).toContain("### Game Mechanics");
  });

  it("accepts pre-filtered nicknames", () => {
    const result = formatContextDocument({
      decklistA: mockDeckA,
      decklistB: mockDeckB,
      glossary: TCG_GLOSSARY,
      nicknames: [{ canonicalName: "Charizard ex", nicknames: ["Zard"] }],
    });

    expect(result).toContain("**Charizard ex**");
    expect(result).toContain("Zard");
    // Should NOT include Dragapult nicknames since we pre-filtered
    expect(result).not.toContain("Pult");
  });
});
