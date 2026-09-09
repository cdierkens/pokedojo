export interface CardSetLineParts {
  localId: null | string;
  rarity: null | string;
  regulationMark: null | string;
  setName: string;
}

/**
 * Render "Ascended Heroes · 016 · Common · H".
 * Used by both CardFaceBody and DeckList row.
 */
export function formatCardSetLine(card: CardSetLineParts): string {
  const parts = [card.setName];
  if (card.localId) parts.push(card.localId);
  if (card.rarity) parts.push(card.rarity);
  if (card.regulationMark) parts.push(card.regulationMark);
  return parts.join(" · ");
}
