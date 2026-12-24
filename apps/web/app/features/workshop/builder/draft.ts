import type { Deck, Decklist, DeckVersion, RulesetRef } from "@pokedojo/types";

import { decklistsEqual, normalizeRulesetRef, parseDecklist, serializeDecklist, toDecklist } from "@pokedojo/logic";

export interface DeckDraft {
  archetype: string;
  decklist: Decklist;
  format: null | string;
  name: string;
  notes: string;
  pasteText: string;
  ruleset: RulesetRef;
}

export type EditorMode = "builder" | "paste";

const normalizeFormat = (format: null | string | undefined): null | string => {
  const trimmed = format?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

const cloneDecklist = (decklist: Decklist): Decklist => ({
  sections: decklist.sections.map((section) => ({
    entries: section.entries.map((entry) => ({ ...entry, ref: { ...entry.ref } })),
    type: section.type,
  })),
});

export function createDeckDraft(deck: Deck, version: DeckVersion | null): DeckDraft {
  const stored = version?.decklist ?? { sections: [] };
  return {
    archetype: deck.archetype ?? "",
    decklist: cloneDecklist(stored),
    format: normalizeFormat(deck.format),
    name: deck.name,
    notes: deck.notes,
    pasteText: serializeDecklist(stored),
    ruleset: normalizeRulesetRef({ id: deck.ruleset.id, label: deck.ruleset.label }),
  };
}

export function isDeckDraftDirty(
  draft: DeckDraft,
  deck: Deck,
  version: DeckVersion | null,
  effectiveMode: EditorMode,
): boolean {
  const savedFormat = normalizeFormat(deck.format);
  const savedRuleset = normalizeRulesetRef({ id: deck.ruleset.id, label: deck.ruleset.label });
  const draftFormat = normalizeFormat(draft.format);
  const draftRuleset = normalizeRulesetRef({ id: draft.ruleset.id, label: draft.ruleset.label });
  if (
    draft.name !== deck.name ||
    draft.notes !== deck.notes ||
    draft.archetype !== (deck.archetype ?? "") ||
    draftFormat !== savedFormat ||
    draftRuleset.id !== savedRuleset.id ||
    draftRuleset.label !== savedRuleset.label
  ) {
    return true;
  }
  const stored = version?.decklist ?? { sections: [] };
  if (effectiveMode === "paste") {
    return draft.pasteText !== serializeDecklist(stored);
  }
  const draftRoundTripped = toDecklist(parseDecklist(serializeDecklist(draft.decklist)));
  return !decklistsEqual(draftRoundTripped, savedDecklist(version));
}

export function isStandardRuleset(ruleset: RulesetRef): boolean {
  return ruleset.id.toLowerCase() === "standard";
}

/** The baseline `saveDeck` compares against: serialized then re-parsed, pruning empty sections. */
export function savedDecklist(version: DeckVersion | null): Decklist {
  const stored = version?.decklist ?? { sections: [] };
  return toDecklist(parseDecklist(serializeDecklist(stored)));
}

/** Save payload text for the visible editor. */
export function saveDecklistText(draft: DeckDraft, effectiveMode: EditorMode): string {
  return effectiveMode === "builder" ? serializeDecklist(draft.decklist) : draft.pasteText;
}

/** The one effective visible mode: builder only when enabled, Standard, and requested. */
export function visibleEditorMode(
  cardSearchEnabled: boolean,
  ruleset: RulesetRef,
  editorMode: EditorMode,
): EditorMode {
  return cardSearchEnabled && isStandardRuleset(ruleset) && editorMode === "builder" ? "builder" : "paste";
}
