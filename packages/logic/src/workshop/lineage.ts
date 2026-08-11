import type { Deck } from "@pokedojo/types";

export interface DeckLineage {
  readonly ancestors: readonly Deck[];
  readonly deck: Deck | null;
  readonly decks: readonly Deck[];
  readonly descendants: readonly Deck[];
}

export function resolveLineage(deckId: string, allDecks: readonly Deck[]): DeckLineage {
  const byId = new Map(allDecks.map((deck) => [deck.id, deck]));
  const deck = byId.get(deckId) ?? null;
  if (deck === null) {
    return { ancestors: [], deck: null, decks: [], descendants: [] };
  }

  const ancestors: Deck[] = [];
  const ancestorVisited = new Set<string>([deck.id]);
  let cursor = deck.parentDeckId;
  while (cursor !== null) {
    if (ancestorVisited.has(cursor)) {
      ancestors.reverse();
      break;
    }
    ancestorVisited.add(cursor);
    const parent = byId.get(cursor);
    if (parent === undefined) break;
    ancestors.unshift(parent);
    cursor = parent.parentDeckId;
  }

  const descendants: Deck[] = [];
  const descendantVisited = new Set<string>([deck.id]);
  const collectDescendants = (parentId: string): void => {
    const children = allDecks.filter((candidate) => candidate.parentDeckId === parentId);
    for (const child of children) {
      if (descendantVisited.has(child.id)) continue;
      descendantVisited.add(child.id);
      descendants.push(child);
      collectDescendants(child.id);
    }
  };
  collectDescendants(deck.id);

  const ordered = [...ancestors, deck, ...descendants];
  const seen = new Set<string>();
  const decks = ordered.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  return { ancestors, deck, decks, descendants };
}
