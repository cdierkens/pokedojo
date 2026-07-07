import type { Deck } from "@pokedojo/types";

import { WorkspaceStore } from "@pokedojo/logic";
import { Effect } from "effect";

import { runWorkshop } from "~/lib/run-workshop";

/**
 * Client-side workshop operations. Each function returns a Promise so
 * components can call them from event handlers / effects without
 * importing the Effect layer plumbing directly.
 */

export function createDeckAction(name: string): Promise<Deck> {
  const now = Date.now();
  const id = `deck-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const trimmed = name.trim();
  const deck: Deck = {
    createdAt: now,
    decklistText: "",
    id,
    name: trimmed.length > 0 ? trimmed : "Untitled deck",
    notes: "",
    updatedAt: now,
  };
  return runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      yield* store.saveDeck(deck);
      return deck;
    }),
  );
}

export function deleteDeckAction(id: string): Promise<void> {
  return runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      yield* store.deleteDeck(id);
    }),
  );
}

export function listDecksAction(): Promise<readonly Deck[]> {
  return runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      return yield* store.listDecks;
    }),
  );
}
