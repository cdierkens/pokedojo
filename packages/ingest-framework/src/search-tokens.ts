/**
 * Generate search tokens for a card.
 * Used for basic text-matching search in Firestore.
 */
export function generateSearchTokens(
  card: {
    readonly category?: string;
    readonly name: string;
    readonly subtypes?: readonly string[];
    readonly types?: readonly string[];
  },
  setName: string
): readonly string[] {
  const tokens = new Set<string>();

  // Name words
  for (const word of tokenize(card.name)) {
    tokens.add(word);
  }

  // Set name words
  for (const word of tokenize(setName)) {
    tokens.add(word);
  }

  // Category (pokemon, trainer, energy)
  if (card.category) {
    tokens.add(card.category.toLowerCase());
  }

  // Types (fire, water, etc.)
  if (card.types) {
    for (const type of card.types) {
      tokens.add(type.toLowerCase());
    }
  }

  // Subtypes (basic, stage1, item, etc.)
  if (card.subtypes) {
    for (const subtype of card.subtypes) {
      tokens.add(subtype.toLowerCase());
    }
  }

  return [...tokens];
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s\-_'']+/)
    .filter((word) => word.length > 1);
}
