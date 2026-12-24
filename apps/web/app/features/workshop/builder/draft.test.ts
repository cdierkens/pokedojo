import type { Deck, DeckVersion } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { createDeckDraft, isDeckDraftDirty, saveDecklistText, visibleEditorMode } from "./draft";

const DECK: Deck = {
  archetype: null,
  createdAt: 1,
  currentVersionId: "v1",
  format: "TEF-30C",
  id: "deck-1",
  name: "Slowking",
  notes: "",
  parentDeckId: null,
  ruleset: { id: "standard", label: "Standard" },
  updatedAt: 1,
};

const VERSION: DeckVersion = {
  changeNote: null,
  createdAt: 1,
  deckId: "deck-1",
  decklist: {
    sections: [
      {
        entries: [{ count: 4, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } }],
        type: "Pokémon",
      },
      { entries: [], type: "Trainer" },
    ],
  },
  id: "v1",
};

describe("createDeckDraft / dirty baseline", () => {
  it("seeds unchanged (including a stored empty section) with no dirty state", () => {
    const draft = createDeckDraft(DECK, VERSION);
    expect(isDeckDraftDirty(draft, DECK, VERSION, "builder")).toBe(false);
    expect(isDeckDraftDirty(draft, DECK, VERSION, "paste")).toBe(false);
    expect(saveDecklistText(draft, "builder")).toContain("4 Slowking SCR 058");
    expect(saveDecklistText(draft, "paste")).toContain("4 Slowking SCR 058");
  });

  it("marks metadata and decklist edits dirty and payload follows effective mode", () => {
    const draft = createDeckDraft(DECK, VERSION);
    const renamed = { ...draft, name: "Renamed" };
    expect(isDeckDraftDirty(renamed, DECK, VERSION, "builder")).toBe(true);

    const pasted = { ...draft, pasteText: "Pokémon: 1\n1 Slowking SCR 58\n\nTotal Cards: 1" };
    expect(isDeckDraftDirty(pasted, DECK, VERSION, "paste")).toBe(true);
    expect(saveDecklistText(pasted, "paste")).toContain("1 Slowking SCR 58");
    expect(saveDecklistText(pasted, "builder")).toContain("4 Slowking SCR 058");
  });
});

describe("visibleEditorMode", () => {
  it("requires flag on, standard ruleset, and builder intent", () => {
    expect(visibleEditorMode(true, DECK.ruleset, "builder")).toBe("builder");
    expect(visibleEditorMode(false, DECK.ruleset, "builder")).toBe("paste");
    expect(visibleEditorMode(true, { id: "expanded", label: "Expanded" }, "builder")).toBe("paste");
    expect(visibleEditorMode(true, DECK.ruleset, "paste")).toBe("paste");
    expect(visibleEditorMode(true, { id: "Standard", label: "Standard" }, "builder")).toBe("builder");
  });
});
