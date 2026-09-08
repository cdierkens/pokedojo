/**
 * Card ID & Energy Normalizer
 *
 * Provides two key abstractions:
 * 1. cardId() — unique key for a card: "{setCode}-{number}" for regular cards,
 *    "energy-{type}" for basic energy (since energy is identical across printings).
 * 2. buildCardIdMap() — builds card count & name maps keyed by card ID from a parsed decklist.
 *
 * Also retains the legacy buildNormalizedCardMap (name-based) for backward compat during migration.
 */

const ENERGY_TYPE_MAP: ReadonlyMap<string, string> = new Map([
  ["{C}", "Colorless"],
  ["{D}", "Darkness"],
  ["{F}", "Fighting"],
  ["{G}", "Grass"],
  ["{L}", "Lightning"],
  ["{M}", "Metal"],
  ["{N}", "Dragon"],
  ["{P}", "Psychic"],
  ["{R}", "Fire"],
  ["{W}", "Water"],
]);

const TCGLIVE_PATTERN = /^Basic \{([A-Z])\} Energy$/;
const CANONICAL_PATTERN = /^(Colorless|Darkness|Fighting|Grass|Lightning|Metal|Dragon|Psychic|Fire|Water) Energy$/;

interface CardIdMapResult {
  /** Card ID → copy count */
  readonly cardCounts: Map<string, number>;
  /** Card ID → display name (normalized for energy) */
  readonly cardNames: Map<string, string>;
}

interface DecklistSection {
  readonly entries: readonly {
    readonly count: number;
    readonly name: string;
    readonly ref: { readonly collectorNumber: string; readonly setCode: string; };
  }[];
}

/**
 * Build card count and name maps keyed by card ID from a parsed decklist.
 */
export function buildCardIdMap(sections: readonly DecklistSection[]): CardIdMapResult {
  const cardCounts = new Map<string, number>();
  const cardNames = new Map<string, string>();

  for (const section of sections) {
    for (const entry of section.entries) {
      const id = cardId(entry.name, entry.ref.setCode, entry.ref.collectorNumber);
      cardCounts.set(id, (cardCounts.get(id) ?? 0) + entry.count);
      if (!cardNames.has(id)) {
        cardNames.set(id, normalizeEnergyName(entry.name));
      }
    }
  }

  return { cardCounts, cardNames };
}

/**
 * Build a card count map from a decklist with normalized energy names.
 * @deprecated Use buildCardIdMap for card-ID-based keying.
 */
export function buildNormalizedCardMap(
  sections: readonly { entries: readonly { count: number; name: string }[] }[],
): Map<string, number> {
  const cards = new Map<string, number>();
  for (const section of sections) {
    for (const entry of section.entries) {
      const name = normalizeEnergyName(entry.name);
      cards.set(name, (cards.get(name) ?? 0) + entry.count);
    }
  }
  return cards;
}

/**
 * Produce a stable card ID. Energy cards get synthetic "energy-{type}" keys
 * (since all printings are functionally identical). All others get "{setCode}-{number}".
 */
export function cardId(name: string, setCode: string, collectorNumber: string): string {
  const normalized = normalizeEnergyName(name);
  if (CANONICAL_PATTERN.test(normalized)) {
    const typeName = normalized.replace(" Energy", "").toLowerCase();
    return `energy-${typeName}`;
  }
  return `${setCode}-${collectorNumber}`;
}

/**
 * Normalize an energy card name to canonical form (e.g., "Psychic Energy").
 * Returns the original name unchanged if it's not an energy card.
 */
export function normalizeEnergyName(name: string): string {
  if (CANONICAL_PATTERN.test(name)) {
    return name;
  }

  const match = TCGLIVE_PATTERN.exec(name);
  if (match) {
    const code = `{${match[1]}}`;
    const typeName = ENERGY_TYPE_MAP.get(code);
    if (typeName) {
      return `${typeName} Energy`;
    }
  }

  for (const [, typeName] of ENERGY_TYPE_MAP) {
    if (name.includes(typeName) && name.toLowerCase().includes("energy")) {
      return `${typeName} Energy`;
    }
  }

  return name;
}
