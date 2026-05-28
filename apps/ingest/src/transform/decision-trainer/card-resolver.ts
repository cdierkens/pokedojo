import type { CardRef } from "@pokedojo/types";

// ---------------------------------------------------------------------------
// Decklist type (matches PassContext.decklists shape)
// ---------------------------------------------------------------------------

interface Decklists {
  readonly playerA: ReadonlyArray<{ readonly cardId: string; readonly name: string }>;
  readonly playerB: ReadonlyArray<{ readonly cardId: string; readonly name: string }>;
}

// ---------------------------------------------------------------------------
// Card Resolution
// ---------------------------------------------------------------------------

/**
 * Resolve a card name to a CardRef using the decklists.
 * Searches the player's own deck first, then opponent's deck.
 * Falls back to a CardRef with empty cardId if unresolvable.
 */
export function resolveCardRef(
  name: string,
  decklists: Decklists,
  playerSide: "a" | "b",
): CardRef {
  const ownDeck = playerSide === "a" ? decklists.playerA : decklists.playerB;
  const oppDeck = playerSide === "a" ? decklists.playerB : decklists.playerA;
  const allCards = [...ownDeck, ...oppDeck];

  const lowerName = name.toLowerCase();

  // Exact match (case-insensitive)
  const exact = allCards.find((c) => c.name.toLowerCase() === lowerName);
  if (exact) return { cardId: exact.cardId, name: exact.name };

  // Partial match: input is a prefix of a card name (e.g. "Dragapult" matches "Dragapult ex")
  const partial = allCards.find((c) =>
    c.name.toLowerCase().startsWith(lowerName),
  );
  if (partial) return { cardId: partial.cardId, name: partial.name };

  // Reverse partial: card name starts with input
  const reverse = allCards.find((c) =>
    lowerName.startsWith(c.name.toLowerCase()),
  );
  if (reverse) return { cardId: reverse.cardId, name: reverse.name };

  // Unresolvable — return with empty cardId so downstream can handle gracefully
  return { cardId: "", name };
}

/**
 * Resolve multiple card names to CardRefs.
 */
export function resolveCardRefs(
  names: readonly string[],
  decklists: Decklists,
  playerSide: "a" | "b",
): CardRef[] {
  return names.map((n) => resolveCardRef(n, decklists, playerSide));
}
